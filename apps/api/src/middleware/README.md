# Middleware

- `error-handler.ts`: the final error handler. Expected errors keep their answer, body-parser
  errors get a fixed 4xx message, and anything else answers `500` "Something went wrong" with a
  `reference` that matches its structured log record.

Express middleware will be added here as needed:
- Current user resolver
- Helmet security headers
- CORS
- Rate limiting
