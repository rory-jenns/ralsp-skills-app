// Builds the Express app: middleware, every route module, then the error handler
const express = require('express')
const cors = require('cors')
const { FRONTEND_ORIGIN } = require('./config')
const { requireAppAccess } = require('./middleware')
const { errorHandler } = require('./errors')

const app = express()
app.use(cors({ origin: FRONTEND_ORIGIN }))
app.use(express.json())
app.use('/api', requireAppAccess)

// Each module is a router holding full /api/... paths
app.use(require('./auth'))
app.use(require('./teams'))
app.use(require('./users'))
app.use(require('./categories'))
app.use(require('./skills'))
app.use(require('./projects'))
app.use(require('./userSkills'))
app.use(require('./search'))
app.use(require('./bulk'))

app.use(errorHandler)

module.exports = app
