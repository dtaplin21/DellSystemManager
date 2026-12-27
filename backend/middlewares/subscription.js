// Middleware to check subscription tier.
// Paid features: panel layout automation and AI-generated layout writes.
// Basic keeps manual panel/patch/QC editing, documents, and document analysis.
const PAID_FEATURES = Object.freeze({
  PANEL_LAYOUT_AUTOMATION: 'premium',
});

const subscriptionCheck = (requiredTier) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    if (req.user.isAdmin === true) {
      return next();
    }

    const currentTier = req.user.subscription || 'basic';

    if (requiredTier === 'premium' && currentTier !== 'premium') {
      return res.status(403).json({
        message: 'This feature requires a premium subscription',
        currentTier,
        requiredTier,
      });
    }

    if (requiredTier === 'basic' && !currentTier) {
      return res.status(403).json({
        message: 'No active subscription',
        requiredTier,
      });
    }

    next();
  };
};

module.exports = { subscriptionCheck, PAID_FEATURES };
