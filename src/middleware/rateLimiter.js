
function loginRateLimiter(req, res, next) {
  next();
}

function apiRateLimiter(req, res, next) {
  next();
}

module.exports = { loginRateLimiter, apiRateLimiter };