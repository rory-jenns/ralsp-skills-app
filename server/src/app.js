// Builds the Express app: middleware, every route module, then the error handler
const express = require('express')
const cors = require('cors')
const { FRONTEND_ORIGIN } = require('./lib/config')
const { requireAppAccess } = require('./lib/middleware')
const { errorHandler } = require('./lib/errors')

const app = express()
app.use(cors({ origin: FRONTEND_ORIGIN }))
app.use(express.json())
app.use('/api', requireAppAccess)

// Each module is a router holding full /api/... paths
app.use(require('./routes/auth'))
app.use(require('./routes/teams'))
app.use(require('./routes/users'))
app.use(require('./routes/categories'))
app.use(require('./routes/skills'))
app.use(require('./routes/projects'))
app.use(require('./routes/userSkills'))
app.use(require('./routes/search'))
app.use(require('./routes/bulk'))
app.use(require('./routes/stats'))

app.use(errorHandler)

module.exports = app
