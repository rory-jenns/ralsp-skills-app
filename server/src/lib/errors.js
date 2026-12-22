// Maps Postgres error codes to HTTP responses; anything else is a 500
const PG_ERRORS = {
    '23505': [409, 'Already exists'],
    '23503': [400, 'Referenced record does not exist'],
    '23514': [400, 'Invalid value'],
    '23502': [400, 'Missing required field'],
}

// Express recognises an error handler by its four parameters, so next must stay
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' })
    const mapped = PG_ERRORS[err.code]
    if (mapped) return res.status(mapped[0]).json({ error: mapped[1] })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
}

module.exports = { PG_ERRORS, errorHandler }
