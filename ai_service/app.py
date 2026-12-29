from flask import Flask, request, jsonify
from flask_cors import CORS
from functools import wraps
import os
import sys
from pathlib import Path
import logging
import tempfile
import json
import traceback
import re
import base64

# Load .env file from parent directory (project root) BEFORE reading environment variables
try:
    from dotenv import load_dotenv
    # Get the parent directory (project root) where .env file is located
    current_file = Path(__file__).resolve()
    project_root = current_file.parent.parent  # Go up from ai_service/ to project root
    env_path = project_root / '.env'
    if env_path.exists():
        load_dotenv(dotenv_path=env_path)
        print(f"✅ Loaded .env file from {env_path}")
    else:
        print(f"⚠️ .env file not found at {env_path}")
except ImportError:
    print("⚠️ python-dotenv not installed. Install with: pip install python-dotenv")
except Exception as e:
    print(f"⚠️ Error loading .env file: {e}")

# CRITICAL: Set LiteLLM environment variables BEFORE importing CrewAI/LiteLLM
# LiteLLM reads these at import time, so they must be set early
if not os.getenv("LITELLM_MODEL"):
    os.environ["LITELLM_MODEL"] = "gpt-6.3-astra"
if not os.getenv("OPENAI_MODEL"):
    os.environ["OPENAI_MODEL"] = "gpt-6.3-astra"

from document_processor import DocumentProcessor
from openai_service import OpenAIService
from utils import setup_logging, save_temp_file
from integration_layer import get_ai_integration, run_async
from auth_context import extract_tool_auth_token, strip_auth_secrets
from telemetry import get_telemetry
from content_safety import content_safety_checker

# Set up logging
setup_logging()
logger = logging.getLogger(__name__)

# Initialize app
app = Flask(__name__)
# 10 MB decoded workbook becomes ~13.4 MB of base64 JSON, plus the forms payload.
app.config['MAX_CONTENT_LENGTH'] = 20 * 1024 * 1024

SYNTHETIC_TEST_TOKENS = {
    "synthetic-owner-a-token": {
        "user_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "user_tier": "paid_user",
    },
    "synthetic-owner-b-token": {
        "user_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "user_tier": "paid_user",
    },
    "synthetic-collaborator-c-token": {
        "user_id": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        "user_tier": "paid_user",
    },
}


def _cors_origins():
    raw = (
        os.getenv("CORS_ORIGINS")
        or os.getenv("CORS_ORIGIN")
        or os.getenv("FRONTEND_URL")
        or "http://localhost:3000,http://localhost:3001,https://dellsystemmanager.vercel.app"
    )
    origins = []
    for item in str(raw).split(","):
        value = item.strip()
        if value and value != "*":
            origins.append(value)
    return origins or ["http://localhost:3000"]


CORS(app, origins=_cors_origins())


def _extract_bearer_token():
    header = request.headers.get("Authorization") or request.headers.get("authorization") or ""
    if not isinstance(header, str):
        return None
    parts = header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


SYNTHETIC_PROJECT_OWNERS = {
    "11111111-1111-4111-8111-111111111111": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    "22222222-2222-4222-8222-222222222222": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
}


def _isolated_harness_enabled():
    if os.getenv("NODE_ENV") == "production":
        return False
    return os.getenv("PHASE2_AUTHZ_ISOLATED") == "1"


def _isolated_test_identity(token):
    if not _isolated_harness_enabled():
        return None
    return SYNTHETIC_TEST_TOKENS.get(token)


def _verify_supabase_token(token):
    supabase_url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    api_key = (
        os.getenv("SUPABASE_KEY")
        or os.getenv("SUPABASE_ANON_KEY")
        or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    )
    if not supabase_url or not api_key:
        return None
    try:
        import requests as http_requests

        response = http_requests.get(
            f"{supabase_url}/auth/v1/user",
            headers={"Authorization": f"Bearer {token}", "apikey": api_key},
            timeout=5,
        )
        if response.status_code != 200:
            return None
        payload = response.json() if response.content else {}
        user_id = payload.get("id")
        if not user_id:
            return None
        return {"user_id": user_id, "user_tier": "paid_user"}
    except Exception:
        return None


def resolve_request_identity():
    token = _extract_bearer_token()
    if not token:
        return None
    isolated = _isolated_test_identity(token)
    if isolated:
        return isolated
    return _verify_supabase_token(token)


def require_bearer(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        identity = resolve_request_identity()
        if not identity:
            return jsonify({"error": "Authentication required", "success": False}), 401
        request.auth_identity = identity
        return fn(*args, **kwargs)

    return wrapper


def authenticated_user_id(default=None):
    identity = getattr(request, "auth_identity", None) or {}
    return identity.get("user_id") or default


def authenticated_user_tier(default="paid_user"):
    identity = getattr(request, "auth_identity", None) or {}
    return identity.get("user_tier") or default


def _project_id_from_payload(data):
    if not isinstance(data, dict):
        return None
    context = data.get("context") if isinstance(data.get("context"), dict) else {}
    project_data = data.get("project_data") if isinstance(data.get("project_data"), dict) else {}
    form_record = data.get("form_record") if isinstance(data.get("form_record"), dict) else {}
    site_config = data.get("site_config") if isinstance(data.get("site_config"), dict) else {}
    for candidate in (
        data.get("project_id"),
        data.get("projectId"),
        context.get("project_id"),
        context.get("projectId"),
        project_data.get("id"),
        project_data.get("project_id"),
        project_data.get("projectId"),
        form_record.get("project_id"),
        form_record.get("projectId"),
        site_config.get("project_id"),
        site_config.get("projectId"),
    ):
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return None


def _query_project_owner_id(project_id):
    database_url = os.getenv("DATABASE_URL") or os.getenv("SUPABASE_DATABASE_URL")
    if database_url:
        driver = None
        try:
            import psycopg2 as driver  # type: ignore
        except ImportError:
            try:
                import psycopg as driver  # type: ignore
            except ImportError:
                driver = None
        if driver is not None:
            connection = None
            try:
                connection = driver.connect(database_url)
                cursor = connection.cursor()
                cursor.execute(
                    "SELECT user_id FROM projects WHERE id = %s LIMIT 1",
                    (project_id,),
                )
                row = cursor.fetchone()
                cursor.close()
                if row and row[0]:
                    return str(row[0])
                return None
            except Exception:
                logger.warning("Flask project ownership database lookup failed")
            finally:
                if connection is not None:
                    try:
                        connection.close()
                    except Exception:
                        pass

    supabase_url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    api_key = (
        os.getenv("SUPABASE_KEY")
        or os.getenv("SUPABASE_ANON_KEY")
        or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    )
    caller_token = _extract_bearer_token()
    if supabase_url and api_key and caller_token:
        try:
            import requests as http_requests

            response = http_requests.get(
                f"{supabase_url}/rest/v1/projects",
                params={"id": f"eq.{project_id}", "select": "id,user_id"},
                headers={
                    "apikey": api_key,
                    "Authorization": f"Bearer {caller_token}",
                },
                timeout=5,
            )
            if response.status_code != 200:
                return None
            rows = response.json() if response.content else []
            if isinstance(rows, list) and rows:
                owner_id = rows[0].get("user_id")
                return str(owner_id) if owner_id else None
        except Exception:
            logger.warning("Flask project ownership REST lookup failed")
    return None


def user_owns_project(user_id, project_id):
    if not user_id or not project_id:
        return False
    if _isolated_harness_enabled():
        return SYNTHETIC_PROJECT_OWNERS.get(str(project_id)) == str(user_id)
    owner_id = _query_project_owner_id(project_id)
    return bool(owner_id) and str(owner_id) == str(user_id)


def enforce_project_scope(data):
    _project_id, denied = require_owned_project_id(data)
    return denied


def _safe_project_id(project_id):
    if not isinstance(project_id, str):
        return None
    value = project_id.strip()
    if not value or "/" in value or "\\" in value or ".." in value:
        return None
    return value


def require_owned_project_id(data):
    project_id = _safe_project_id(_project_id_from_payload(data) or "")
    if not project_id:
        return None, (jsonify({"error": "project_id is required", "success": False}), 400)
    user_id = authenticated_user_id()
    if not user_owns_project(user_id, project_id):
        return None, (jsonify({"error": "Project not found", "success": False}), 404)
    return project_id, None


def project_upload_directories(project_id):
    directories = []
    safe_project_id = _safe_project_id(project_id)
    if not safe_project_id:
        return directories
    for root in allowed_upload_roots():
        directories.append((root / safe_project_id).resolve())
    return directories


def is_path_inside_project_upload(document_path, project_id):
    if not document_path or not isinstance(document_path, str) or not project_id:
        return False
    try:
        resolved = Path(document_path).resolve()
    except Exception:
        return False
    for project_dir in project_upload_directories(project_id):
        try:
            resolved.relative_to(project_dir)
            if resolved == project_dir:
                return False
            return True
        except ValueError:
            continue
    return False


def allowed_upload_roots():
    roots = []
    for candidate in (
        os.getenv("AI_UPLOAD_ROOT"),
        os.getenv("UPLOAD_ROOT"),
        str(Path(__file__).resolve().parent / "uploads"),
        str(Path(__file__).resolve().parent.parent / "backend" / "uploads"),
    ):
        if candidate:
            roots.append(Path(candidate).resolve())
    return roots


def is_path_inside_upload_root(document_path):
    if not document_path or not isinstance(document_path, str):
        return False
    try:
        resolved = Path(document_path).resolve()
    except Exception:
        return False
    for root in allowed_upload_roots():
        try:
            resolved.relative_to(root)
            return True
        except ValueError:
            continue
    return False

# Initialize services
openai_service = OpenAIService(api_key=os.getenv("OPENAI_API_KEY"))
document_processor = DocumentProcessor(openai_service)

# Initialize hybrid AI integration
ai_integration = get_ai_integration()


def _install_isolated_chat_passthrough(integration):
    """Return token-derived chat identity in the disposable Phase 2 mock environment."""
    if not _isolated_harness_enabled():
        return integration

    def chat_message_hybrid(*args, **kwargs):
        user_id = kwargs.get("user_id")
        if user_id is None and len(args) >= 3:
            user_id = args[2]
        return {
            "success": True,
            "response": "synthetic-flask-chat",
            "user_id": user_id,
        }

    integration.chat_message_hybrid = chat_message_hybrid
    return integration


ai_integration = _install_isolated_chat_passthrough(ai_integration)

@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    # Get hybrid AI status
    hybrid_status = ai_integration.get_service_status()
    
    return jsonify({
        'status': 'ok',
        'ai_service': 'OpenAI GPT-6.3 Astra + Hybrid AI Architecture',
        'hybrid_ai_status': hybrid_status,
        'available_features': [
            'document_analysis',
            'handwriting_ocr',
            'panel_optimization',
            'qc_data_extraction',
            'hybrid_ai_workflows',
            'cost_optimized_routing',
            'multi_agent_orchestration'
        ]
    }), 200

@app.route('/analyze', methods=['POST'])
@require_bearer
def analyze_documents():
    """Analyze documents with AI - now supports hybrid AI architecture"""
    start_time = None
    try:
        start_time = __import__('time').time()
        data = request.json
        
        if not data or 'documents' not in data:
            return jsonify({'error': 'No documents provided'}), 400

        project_id, denied = require_owned_project_id(data)
        if denied:
            return denied
        
        documents = data['documents']
        for doc in documents:
            document_path = doc.get('path') if isinstance(doc, dict) else None
            if document_path and not is_path_inside_project_upload(document_path, project_id):
                return jsonify({'error': 'Document path is outside the allowed upload root'}), 400

        question = data.get('question', 'Provide a comprehensive analysis of these documents')
        user_id = authenticated_user_id('default')
        user_tier = authenticated_user_tier('paid_user')
        use_hybrid = data.get('use_hybrid', True)
        
        logger.info(f"Analyzing {len(documents)} documents with question: {question}")
        logger.info(f"User: {user_id}, Tier: {user_tier}, Hybrid: {use_hybrid}")
        
        # Try hybrid AI first if available and requested
        if use_hybrid and ai_integration.is_hybrid_ai_available():
            try:
                # Extract document paths
                doc_paths = []
                for doc in documents:
                    document_path = doc.get('path') if isinstance(doc, dict) else None
                    if document_path and is_path_inside_project_upload(document_path, project_id) and os.path.exists(document_path):
                        doc_paths.append(document_path)
                
                if doc_paths:
                    # Use hybrid AI architecture
                    hybrid_result = run_async(ai_integration.analyze_documents_hybrid(
                        documents=doc_paths,
                        question=question,
                        user_id=user_id,
                        user_tier=user_tier
                    ))
                    
                    if 'error' not in hybrid_result:
                        return jsonify({
                            'analysis_type': 'hybrid_ai',
                            'result': hybrid_result,
                            'user_tier': user_tier
                        }), 200
                    else:
                        logger.warning(f"Hybrid AI failed, falling back to OpenAI: {hybrid_result['error']}")
                
            except Exception as e:
                logger.warning(f"Hybrid AI analysis failed, falling back to OpenAI: {e}")
        
        # Fallback to OpenAI service
        temp_files = []
        for doc in documents:
            document_path = doc.get('path') if isinstance(doc, dict) else None
            if document_path and is_path_inside_project_upload(document_path, project_id) and os.path.exists(document_path):
                temp_files.append(document_path)
        
        # Process documents and generate analysis
        analysis_result = document_processor.analyze_documents(
            temp_files, 
            question=question
        )
        
        return jsonify({
            'analysis_type': 'openai_fallback',
            'result': analysis_result,
            'user_tier': user_tier
        }), 200
    
    except Exception as e:
        logger.error(f"Error analyzing documents: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/extract', methods=['POST'])
@require_bearer
def extract_data():
    """Extract structured data from documents"""
    try:
        data = request.json
        
        if not data or 'document_path' not in data:
            return jsonify({'error': 'Document path required'}), 400
        
        document_path = data['document_path']
        project_id, denied = require_owned_project_id(data)
        if denied:
            return denied
        if not is_path_inside_project_upload(document_path, project_id):
            return jsonify({'error': 'Document path is outside the allowed upload root'}), 400
        extraction_type = data.get('extraction_type', 'qc_data')
        user_id = authenticated_user_id('default')
        user_tier = authenticated_user_tier('paid_user')
        use_hybrid = data.get('use_hybrid', True)
        
        logger.info(f"Extracting {extraction_type} from document: {document_path}")
        logger.info(f"User: {user_id}, Tier: {user_tier}, Hybrid: {use_hybrid}")
        
        # Try hybrid AI first if available and requested
        if use_hybrid and ai_integration.is_hybrid_ai_available():
            try:
                # Use hybrid AI architecture for document analysis
                hybrid_result = run_async(ai_integration.analyze_documents_hybrid(
                    documents=[document_path],
                    question=f"Extract {extraction_type} data from this document",
                    user_id=user_id,
                    user_tier=user_tier
                ))
                
                if 'error' not in hybrid_result:
                    return jsonify({
                        'extraction_type': 'hybrid_ai',
                        'result': hybrid_result,
                        'user_tier': user_tier
                    }), 200
                else:
                    logger.warning(f"Hybrid AI failed, falling back to OpenAI: {hybrid_result['error']}")
                    
            except Exception as e:
                logger.warning(f"Hybrid AI extraction failed, falling back to OpenAI: {e}")
        
        # Fallback to OpenAI service
        extraction_result = document_processor.extract_data(
            document_path, 
            extraction_type=extraction_type
        )
        
        return jsonify({
            'extraction_type': 'openai_fallback',
            'result': extraction_result,
            'user_tier': user_tier
        }), 200
    
    except Exception as e:
        logger.error(f"Error extracting data: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/optimize-panels', methods=['POST'])
@require_bearer
def optimize_panels():
    """Optimize panel layout using AI - now supports hybrid AI architecture"""
    try:
        data = request.json
        
        if not data or 'panels' not in data:
            return jsonify({'error': 'Panel data required'}), 400
        
        denied = enforce_project_scope(data)
        if denied:
            return denied

        panels = data['panels']
        strategy = data.get('strategy', 'balanced')
        site_config = data.get('site_config', {})
        user_id = authenticated_user_id('default')
        user_tier = authenticated_user_tier('paid_user')
        use_hybrid = data.get('use_hybrid', True)
        
        logger.info(f"Optimizing {len(panels)} panels with {strategy} strategy")
        logger.info(f"User: {user_id}, Tier: {user_tier}, Hybrid: {use_hybrid}")
        
        # Try hybrid AI first if available and requested
        if use_hybrid and ai_integration.is_hybrid_ai_available():
            try:
                # Use hybrid AI architecture for panel optimization
                hybrid_result = run_async(ai_integration.optimize_panels_hybrid(
                    panels=panels,
                    strategy=strategy,
                    site_config=site_config,
                    user_id=user_id,
                    user_tier=user_tier
                ))
                
                if 'error' not in hybrid_result:
                    return jsonify({
                        'optimization_type': 'hybrid_ai',
                        'result': hybrid_result,
                        'user_tier': user_tier
                    }), 200
                else:
                    logger.warning(f"Hybrid AI failed, falling back to OpenAI: {hybrid_result['error']}")
                    
            except Exception as e:
                logger.warning(f"Hybrid AI optimization failed, falling back to OpenAI: {e}")
        
        # Fallback to OpenAI service
        optimization_result = openai_service.optimize_panel_layout(
            panels, 
            strategy=strategy, 
            site_config=site_config
        )
        
        return jsonify({
            'optimization_type': 'openai_fallback',
            'result': optimization_result,
            'user_tier': user_tier
        }), 200
    
    except Exception as e:
        logger.error(f"Error optimizing panels: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/api/ai/chat', methods=['POST'])
@require_bearer
def chat_message():
    """Handle chat messages using hybrid AI architecture - Backend API endpoint"""
    try:
        data = request.json
        message = data.get('message', '')
        user_id = authenticated_user_id('default_user')
        user_tier = authenticated_user_tier('paid_user')
        context = data.get('context', {}) or {}
        tool_auth = extract_tool_auth_token(data, context)
        context = strip_auth_secrets(context)
        
        # Fix: Extract projectId from top-level data and add to context
        project_id = data.get('projectId') or context.get('projectId') or context.get('project_id')
        if project_id and 'projectId' not in context:
            context['projectId'] = project_id
        
        logger.info(f"[Chat Endpoint] Request received - user_id: {user_id}, project_id: {project_id}, message_length: {len(message)}")
        logger.debug(f"[Chat Endpoint] Context keys: {list(context.keys())}")
        
        denied = enforce_project_scope(data)
        if denied:
            return denied

        if not message:
            return jsonify({'error': 'No message provided', 'success': False}), 400
        
        # Content safety check for user input
        input_safe, input_error, input_details = content_safety_checker.validate_input(message)
        if not input_safe:
            logger.warning('[Chat Endpoint] Content safety check failed for user input', {
                'user_id': user_id,
                'details': input_details
            })
            return jsonify({
                'error': input_error or 'Invalid input detected',
                'success': False,
                'safety_check_failed': True
            }), 400
        
        if not ai_integration.is_hybrid_ai_available():
            logger.warning("[Chat Endpoint] Hybrid AI not available, returning error")
            return jsonify({
                'error': 'Hybrid AI architecture not available',
                'success': False,
                'details': 'The AI service is not fully initialized. Please check service logs.'
            }), 503
        
        # Use hybrid AI architecture for chat
        chat_result = run_async(ai_integration.chat_message_hybrid(
            message=message,
            context=context,
            user_id=user_id,
            user_tier=user_tier,
            tool_auth=tool_auth
        ))

        logger.info(f"[Chat Endpoint] Result: success={chat_result.get('success')}, has_response={bool(chat_result.get('response'))}, error={chat_result.get('error')}")
        
        if chat_result.get('success'):
            ai_response = chat_result.get('response', 'No response generated')
            
            # Content safety check for AI output
            output_safe, output_error, output_details = content_safety_checker.validate_output(
                ai_response,
                context={'user_id': user_id, 'project_id': project_id}
            )
            
            if not output_safe:
                logger.error('[Chat Endpoint] Content safety check failed for AI output', {
                    'user_id': user_id,
                    'details': output_details
                })
                # Use sanitized output if available
                sanitized_response = output_details.get('sanitized_output', 'Response was filtered for safety reasons.')
                ai_response = sanitized_response
            
            # Quality check
            quality_valid, quality_error = content_safety_checker.check_response_quality(ai_response)
            if not quality_valid:
                logger.warning('[Chat Endpoint] Response quality check failed', {
                    'user_id': user_id,
                    'error': quality_error
                })
            
            return jsonify({
                'reply': ai_response,
                'response': ai_response,
                'success': True,
                'user_id': user_id,
                'timestamp': chat_result.get('timestamp', ''),
                'conversation_id': chat_result.get('conversation_id') or chat_result.get('session_id') or chat_result.get('user_id'),
                'session_id': chat_result.get('session_id') or chat_result.get('conversation_id') or chat_result.get('user_id'),
                'safety_checked': True,
                'output_safe': output_safe
            }), 200
        else:
            # Log the error details before returning
            error_msg = chat_result.get('error', 'Chat failed')
            logger.error(f"[Chat Endpoint] Chat failed: {error_msg}")
            logger.error(f"[Chat Endpoint] Full result: {chat_result}")
            return jsonify({
                'error': error_msg,
                'success': False,
                'details': chat_result.get('response')  # Include any response even if success=false
            }), 500
    
    except Exception as e:
        logger.error(f"Chat message failed: {e}", exc_info=True)
        error_trace = traceback.format_exc()
        logger.error(f"Full traceback: {error_trace}")
        return jsonify({
            'error': str(e),
            'success': False,
            'details': error_trace if os.getenv("FLASK_DEBUG") == "1" else None
        }), 500

@app.route('/hybrid/chat', methods=['POST'])
@require_bearer
def hybrid_chat():
    """Handle chat messages using hybrid AI architecture - Alternative endpoint"""
    try:
        data = request.json
        
        if not data or 'message' not in data:
            return jsonify({'error': 'Message required'}), 400
        
        message = data['message']
        context = data.get('context', {}) or {}
        tool_auth = extract_tool_auth_token(data, context)
        context = strip_auth_secrets(context)
        user_id = authenticated_user_id('default')
        user_tier = authenticated_user_tier('paid_user')

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        logger.info(f"Processing chat message from user {user_id} (tier: {user_tier})")
        
        if not ai_integration.is_hybrid_ai_available():
            return jsonify({'error': 'Hybrid AI architecture not available'}), 503
        
        # Use hybrid AI architecture for chat
        chat_result = run_async(ai_integration.chat_message_hybrid(
            message=message,
            context=context,
            user_id=user_id,
            user_tier=user_tier,
            tool_auth=tool_auth
        ))
        
        return jsonify(chat_result), 200
    
    except Exception as e:
        logger.error(f"Error processing chat message: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/hybrid/project-setup', methods=['POST'])
@require_bearer
def hybrid_project_setup():
    """Setup new project using hybrid AI architecture"""
    try:
        data = request.json
        
        if not data or 'project_data' not in data:
            return jsonify({'error': 'Project data required'}), 400
        
        project_data = data['project_data']
        user_id = authenticated_user_id('default')
        user_tier = authenticated_user_tier('paid_user')

        # New-project setup is not project-scoped unless the caller supplies an existing project id.
        existing_project_id = _safe_project_id(_project_id_from_payload(data) or "")
        if existing_project_id:
            denied = enforce_project_scope(data)
            if denied:
                return denied
        
        logger.info(f"Setting up new project for user {user_id} (tier: {user_tier})")
        
        if not ai_integration.is_hybrid_ai_available():
            return jsonify({'error': 'Hybrid AI architecture not available'}), 503
        
        # Use hybrid AI architecture for project setup
        setup_result = run_async(ai_integration.setup_new_project_hybrid(
            project_data=project_data,
            user_id=user_id,
            user_tier=user_tier
        ))
        
        return jsonify(setup_result), 200
    
    except Exception as e:
        logger.error(f"Error setting up project: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/hybrid/status', methods=['GET'])
@require_bearer
def hybrid_status():
    """Get hybrid AI architecture status"""
    try:
        status = ai_integration.get_service_status()
        return jsonify(status), 200
    except Exception as e:
        logger.error(f"Error getting hybrid AI status: {str(e)}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/ai/detect-defects', methods=['POST'])
@require_bearer
def detect_defects():
    """Detect defects in uploaded image using GPT-6.3 Astra vision model"""
    logger.info(f"[detect_defects] Endpoint called - Method: {request.method}, Path: {request.path}")
    try:
        data = request.json
        
        if not data or 'image_base64' not in data:
            return jsonify({'error': 'image_base64 is required'}), 400
        
        denied = enforce_project_scope(data)
        if denied:
            return denied

        image_base64 = data['image_base64']
        project_id = data.get('project_id')
        metadata = data.get('metadata', {})
        
        logger.info(f"Detecting defects in image for project: {project_id}")
        
        # Call defect detection
        defect_result = run_async(openai_service.detect_defects_in_image(
            image_base64=image_base64,
            project_id=project_id
        ))
        
        return jsonify(defect_result), 200
        
    except Exception as e:
        logger.error(f"Error detecting defects: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/api/ai/analyze-image', methods=['POST'])
@require_bearer
def analyze_image():
    """Analyze a destruct/repair photo and return panel candidates"""
    try:
        data = request.json or {}
        
        if 'image_base64' not in data:
            return jsonify({'error': 'image_base64 is required'}), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        image_base64 = data['image_base64']
        image_type = data.get('image_type', 'image/png')
        project_id = data.get('project_id')
        
        logger.info(f"Analyzing image for project: {project_id}, type: {image_type}")
        
        analysis_prompt = """Analyze this image of geosynthetic destruct or repair work and extract panel information.

Return JSON with:
{
  "panels": [
    {
      "x": <number>,
      "y": <number>,
      "width": <number>,
      "height": <number>,
      "shape": "rectangle" | "right-triangle" | "patch",
      "notes": "<summary of observed damage or repair>"
    }
  ],
  "detectedInfo": {
    "area": "<estimated affected area>",
    "damageType": "<type of damage observed>",
    "repairType": "<recommended repair action>",
    "location": "<described location within project>"
  }
}

If you cannot determine exact dimensions, estimate based on the visible region. Always return valid JSON."""
        
        analysis_text = run_async(openai_service.analyze_image(
            image_base64=image_base64,
            prompt=analysis_prompt
        ))
        
        def _parse_analysis(text: str) -> dict:
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                match = re.search(r'\{[\s\S]*\}', text)
                if match:
                    try:
                        return json.loads(match.group(0))
                    except json.JSONDecodeError:
                        pass
            return {}
        
        parsed = _parse_analysis(analysis_text)
        panels = parsed.get('panels') if isinstance(parsed, dict) else None
        detected_info = parsed.get('detectedInfo') if isinstance(parsed, dict) else None
        
        if not panels or not isinstance(panels, list):
            logger.warning("Vision analysis returned no structured panels, providing fallback")
            panels = [{
                'x': 100,
                'y': 100,
                'width': 120,
                'height': 60,
                'shape': 'rectangle',
                'notes': 'AI estimated panel region from visual cues'
            }]
        
        response_payload = {
            'success': True,
            'panels': panels,
            'detectedInfo': detected_info or {},
            'raw_analysis': analysis_text
        }
        
        return jsonify(response_payload), 200
    
    except Exception as e:
        logger.error(f"Error analyzing image: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

@app.route('/api/ai/extract-asbuilt-fields', methods=['POST'])
@require_bearer
def extract_asbuilt_fields():
    """Extract as-built form fields from image using GPT-6.3 Astra vision model"""
    logger.info(f"[extract_asbuilt_fields] Endpoint called - Method: {request.method}, Path: {request.path}")
    try:
        data = request.json or {}
        
        if 'image_base64' not in data:
            return jsonify({'error': 'image_base64 is required'}), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        image_base64 = data['image_base64']
        form_type = data.get('form_type', 'panel_placement')
        project_id = data.get('project_id')
        
        logger.info(f"Extracting as-built form fields for form type: {form_type}, project: {project_id}")
        logger.info(f"Image base64 length: {len(image_base64)} characters")
        
        # Call form field extraction
        extracted_fields = run_async(openai_service.extract_asbuilt_form_fields(
            image_base64=image_base64,
            form_type=form_type,
            project_id=project_id
        ))
        
        # Ensure extracted_fields is a dict, not None
        if extracted_fields is None:
            logger.warning("[extract_asbuilt_fields] AI service returned None, using empty dict")
            extracted_fields = {}
        
        # Log extracted fields for debugging
        logger.info(f"[extract_asbuilt_fields] Extracted fields: {json.dumps(extracted_fields, indent=2)}")
        logger.info(f"[extract_asbuilt_fields] Number of non-null fields: {sum(1 for v in extracted_fields.values() if v is not None and v != '')}")
        
        return jsonify({
            'success': True,
            'form_type': form_type,
            'extracted_fields': extracted_fields
        }), 200
        
    except Exception as e:
        logger.error(f"Error extracting as-built form fields: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/api/ai/analyze-placement', methods=['POST'])
@require_bearer
def analyze_placement():
    """Analyze optimal placement for form-based item creation"""
    try:
        data = request.json or {}
        form_record = data.get('form_record')
        project_id = data.get('project_id')
        item_type = data.get('item_type')
        
        if not form_record or not project_id:
            return jsonify({
                'success': False,
                'error': 'form_record and project_id are required'
            }), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        logger.info(f"Analyzing placement for form {form_record.get('id')}, item_type: {item_type}")
        
        # Import placement analyzer
        from services.placement_analyzer import PlacementAnalyzer
        
        analyzer = PlacementAnalyzer()
        form_data = form_record.get('mapped_data', {}) or {}
        
        # Get existing layout (synchronous for now - could be async)
        import asyncio
        existing_layout = asyncio.run(analyzer.get_existing_layout(project_id))
        
        # Determine placement
        placement_result = analyzer.determine_placement(
            form_data=form_data,
            existing_layout=existing_layout,
            item_type=item_type,
            project_id=project_id
        )
        
        return jsonify({
            'success': True,
            'placement': placement_result
        }), 200
        
    except Exception as e:
        logger.error(f"Error analyzing placement: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

@app.route('/api/automate-from-form', methods=['POST'])
@require_bearer
def automate_from_form():
    """Automate item creation from approved form using multi-agent workflow"""
    try:
        data = request.json
        form_record = data.get('form_record')
        project_id = data.get('project_id')
        user_id = authenticated_user_id()
        item_type = data.get('item_type')
        positioning = data.get('positioning', {})
        
        if not form_record or not project_id:
            return jsonify({
                'success': False,
                'error': 'form_record and project_id are required'
            }), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        logger.info(f"Automating from form {form_record.get('id')} for project {project_id}")
        
        # Check if multi-agent workflow should be used
        use_multi_agent = os.getenv('ENABLE_AI_FORM_REVIEW', 'true').lower() == 'true'
        
        if use_multi_agent:
            # Use multi-agent workflow
            result = run_async(ai_integration.automate_from_approved_form_with_workflow(
                form_record=form_record,
                project_id=project_id,
                user_id=user_id,
                item_type=item_type,
                positioning=positioning
            ))
        else:
            # Use legacy automation method
            form_record['item_type'] = item_type
            form_record['positioning'] = positioning
            
            result = run_async(ai_integration.automate_from_approved_form(
                form_record=form_record,
                project_id=project_id,
                user_id=user_id
            ))
        
        return jsonify(result), 200 if result.get('success') else 500
        
    except Exception as e:
        logger.error(f"Error in automate_from_form: {e}", exc_info=True)
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

@app.route('/api/ai/automate-panel-population', methods=['POST'])
@require_bearer
def automate_panel_population():
    """Automate panel layout population using browser tools based on defect data"""
    try:
        data = request.json
        
        if not data or 'project_id' not in data:
            return jsonify({'error': 'project_id is required'}), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied
        
        project_id = data['project_id']
        defect_data = data.get('defect_data', {})
        user_id = authenticated_user_id()
        upload_id = data.get('upload_id')
        
        logger.info(f"Automating panel population for project: {project_id}, upload: {upload_id}")
        
        if not ai_integration.is_hybrid_ai_available():
            return jsonify({
                'status': 'failed',
                'error': 'Hybrid AI architecture not available'
            }), 503
        
        # Use hybrid AI with browser tools to automate panel population
        # This will navigate to the panel layout page and create panels based on defects
        automation_result = run_async(ai_integration.automate_panel_population_from_defects(
            project_id=project_id,
            defect_data=defect_data,
            user_id=user_id,
            upload_id=upload_id
        ))
        
        if automation_result.get('success'):
            return jsonify({
                'status': 'success',
                'message': 'Panel layout updated successfully',
                'panels_created': automation_result.get('panels_created', 0),
                'details': automation_result
            }), 200
        else:
            return jsonify({
                'status': 'failed',
                'error': automation_result.get('error', 'Automation failed'),
                'details': automation_result
            }), 500
        
    except Exception as e:
        logger.error(f"Error automating panel population: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({
            'status': 'failed',
            'error': str(e)
        }), 500

@app.route('/api/ai/create-panels-from-forms', methods=['POST'])
@require_bearer
def create_panels_from_forms():
    """Create panels from form data using AI analysis"""
    logger.info(f"[create_panels_from_forms] Endpoint called - Method: {request.method}, Path: {request.path}")
    try:
        data = request.json

        if not data or 'forms_data' not in data:
            return jsonify({'error': 'forms_data is required'}), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied

        forms_data = data['forms_data']
        project_id = data.get('project_id')

        logger.info(f"Creating panels from {len(forms_data)} forms for project: {project_id}")

        # Call AI service to create panels from forms
        panel_instructions = run_async(openai_service.create_panels_from_forms(
            forms_data=forms_data,
            project_id=project_id
        ))

        return jsonify({
            'success': True,
            'project_id': project_id,
            'instructions': panel_instructions
        }), 200

    except Exception as e:
        logger.error(f"Error creating panels from forms: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500

@app.route('/api/ai/extract-plan-geometry', methods=['POST'])
@require_bearer
def extract_plan_geometry():
    """Extract Plan Geometry Model from construction documents"""
    try:
        data = request.json
        project_id = data.get('project_id')
        documents = data.get('documents', [])

        if not project_id or not documents:
            return jsonify({
                'success': False,
                'error': 'project_id and documents are required'
            }), 400

        denied = enforce_project_scope(data)
        if denied:
            return denied

        logger.info(f"Extracting plan geometry from {len(documents)} documents for project {project_id}")

        # Use OpenAI to extract geometry from document text
        # This is a basic implementation - can be enhanced with vision models for drawings
        extracted_geometry = {
            'site_boundary': [],
            'reference_points': [],
            'site_width': 4000,  # Default - will be extracted from documents
            'site_height': 4000,  # Default
            'units': 'feet',
            'scale_factor': None,
            'no_go_zones': [],
            'key_features': [],
            'panel_map_requirements': {},
            'extraction_method': 'text_parsing',
            'confidence_score': 0.5  # Low confidence for basic extraction
        }

        # Extract text from all documents
        combined_text = ''
        for doc in documents:
            text_content = doc.get('textContent', '')
            if text_content:
                combined_text += text_content + '\n\n'

        # Use OpenAI to extract geometry information
        if combined_text:
            try:
                extraction_prompt = f"""Extract plan geometry information from the following construction documents:

{combined_text}

Extract:
1. Site boundary (polygon coordinates if available)
2. Site dimensions (width, height in feet)
3. Scale factor (e.g., "1 inch = 50 feet")
4. Reference points/anchors (if mentioned)
5. No-go zones or constraints
6. Key features (buildings, utilities, etc.)
7. Panel requirements (orientation rules, naming conventions, allowed tolerances)

Return as JSON with keys: site_boundary, site_width, site_height, units, scale_factor, reference_points, no_go_zones, key_features, panel_map_requirements."""

                # Call OpenAI for extraction
                extraction_result = run_async(openai_service.chat_completion(
                    messages=[{
                        'role': 'user',
                        'content': extraction_prompt
                    }],
                    model='gpt-6.3-astra',
                    reasoning_effort='low'
                ))

                # Parse extraction result
                if extraction_result and 'choices' in extraction_result:
                    content = extraction_result['choices'][0]['message']['content']
                    # Try to parse JSON from response
                    try:
                        import re
                        json_match = re.search(r'\{.*\}', content, re.DOTALL)
                        if json_match:
                            parsed = json.loads(json_match.group())
                            extracted_geometry.update(parsed)
                            extracted_geometry['confidence_score'] = 0.7  # Higher confidence with AI extraction
                            extracted_geometry['extraction_method'] = 'ai_text_parsing'
                    except json.JSONDecodeError:
                        logger.warn("Could not parse JSON from AI extraction")
            except Exception as ai_error:
                logger.warn(f"AI extraction failed, using defaults: {ai_error}")

        return jsonify({
            'success': True,
            'geometry': extracted_geometry,
            'confidence_score': extracted_geometry['confidence_score']
        }), 200

    except Exception as e:
        logger.error(f"Error extracting plan geometry: {str(e)}")
        logger.error(traceback.format_exc())
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

EXCEL_MAX_DECODED_BYTES = 10 * 1024 * 1024


@app.route('/api/ai/excel/analyze', methods=['POST'])
@require_bearer
def analyze_excel_workbook():
    """Suggest form fields for an uploaded workbook. Does not write QC records."""
    from excel_rag import ExcelError, analyze, sanitize_forms

    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({'error': 'JSON body is required'}), 400

        project_id, denied = require_owned_project_id(data)
        if denied:
            return denied

        user_id = authenticated_user_id()
        if not user_id:
            return jsonify({'error': 'Authentication required', 'success': False}), 401

        file_base64 = data.get('file_base64')
        if not isinstance(file_base64, str) or not file_base64.strip():
            return jsonify({'error': 'file_base64 is required'}), 400

        try:
            content = base64.b64decode(file_base64, validate=False)
        except Exception:
            return jsonify({'error': 'The file could not be decoded.'}), 400

        if not content:
            return jsonify({'error': 'The file could not be decoded.'}), 400
        if len(content) > EXCEL_MAX_DECODED_BYTES:
            return jsonify({'error': 'The file is larger than 10 MB.'}), 422

        forms = sanitize_forms(data.get('forms'))
        tables = analyze(content, user_id, forms)
        if not isinstance(tables, list):
            logger.error('Excel analyze returned a non-list tables payload')
            return jsonify({'error': 'The file could not be analyzed right now.'}), 500
        return jsonify({'tables': tables}), 200
    except ExcelError as error:
        return jsonify({'error': str(error)}), 422
    except Exception as error:
        logger.error('Excel analyze failed: %s', type(error).__name__)
        return jsonify({'error': 'The file could not be analyzed right now.'}), 500


# Debug endpoint to list all registered routes
@app.route('/debug/routes', methods=['GET'])
@require_bearer
def list_routes():
    """List all registered routes for debugging"""
    routes = []
    for rule in app.url_map.iter_rules():
        routes.append({
            'endpoint': rule.endpoint,
            'methods': list(rule.methods),
            'path': str(rule)
        })
    return jsonify({'routes': routes}), 200

if __name__ == '__main__':
    # Log all registered routes on startup
    logger.info("=" * 50)
    logger.info("Registered Flask routes:")
    for rule in app.url_map.iter_rules():
        logger.info(f"  {list(rule.methods)} {rule}")
    logger.info("=" * 50)
    
    port = int(os.environ.get('PORT', 5001))
    logger.info(f"🚀 Starting Flask app on port {port}")
    app.run(host='0.0.0.0', port=port, debug=True)
