class AppError extends Error {
  constructor(message, statusCode = 400, errors) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true; // expected error, not a server bug
    if (errors) this.errors = errors; // list of { field, message }, sent to the client
  }
}

module.exports = AppError;