'use strict';

function passthrough(req, res, next) {
  next();
}

module.exports = {
  generalLimiter: passthrough,
  authLimiter: passthrough,
  aiLimiter: passthrough,
  uploadLimiter: passthrough,
};
