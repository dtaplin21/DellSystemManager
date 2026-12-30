import Foundation

class ServerSettingsService {
    static let shared = ServerSettingsService()
    
    private let serverURLKey = "custom_server_url"
    
    private init() {}
    
    /// Production backend used by the live web app. The AI host is not a valid API fallback.
    private let documentedBackendURL = "https://geosyntec-backend-ugea.onrender.com"
    private let aiServiceHost = "https://quality-control-quality-assurance.onrender.com"

    /// Get the configured server URL, with fallback priority:
    /// 1. User-configured URL (from UserDefaults)
    /// 2. Info.plist API_BASE_URL
    /// 3. Documented production backend
    var serverURL: String {
        // First check UserDefaults for custom URL
        if let customURL = UserDefaults.standard.string(forKey: serverURLKey),
           !customURL.isEmpty {
            return sanitizedServerURL(customURL)
        }
        
        // Fall back to Info.plist
        if let apiURL = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String,
           !apiURL.isEmpty {
            return sanitizedServerURL(apiURL)
        }
        
        // Production fallback uses the documented backend host
        return documentedBackendURL
    }

    private func sanitizedServerURL(_ rawURL: String) -> String {
        let trimmed = rawURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed.hasPrefix("$(") {
            return documentedBackendURL
        }
        if trimmed == aiServiceHost || trimmed.hasPrefix("\(aiServiceHost)/") {
            return documentedBackendURL
        }
        return trimmed
    }
    
    /// Set a custom server URL
    func setServerURL(_ url: String) {
        let trimmedURL = url.trimmingCharacters(in: .whitespacesAndNewlines)
        UserDefaults.standard.set(trimmedURL, forKey: serverURLKey)
        UserDefaults.standard.synchronize()
        
        // Notify APIClient to update its base URL
        NotificationCenter.default.post(name: .serverURLDidChange, object: nil)
    }
    
    /// Clear custom server URL (revert to Info.plist or default)
    func clearCustomServerURL() {
        UserDefaults.standard.removeObject(forKey: serverURLKey)
        UserDefaults.standard.synchronize()
        NotificationCenter.default.post(name: .serverURLDidChange, object: nil)
    }
    
    /// Check if using custom URL
    var hasCustomURL: Bool {
        return UserDefaults.standard.string(forKey: serverURLKey) != nil
    }
}

extension Notification.Name {
    static let serverURLDidChange = Notification.Name("serverURLDidChange")
}

