// API entry point. The code lives in src/: app.js wires up the routers, one file per resource.
require('dotenv').config()
const { initSchema } = require('./db')
const { PORT } = require('./src/lib/config')
const app = require('./src/app')

async function start() {
    await initSchema()
    app.listen(PORT, () => console.log('API listening on', PORT))
}

start().catch(err => {
    console.error('Startup failed:', err)
    process.exit(1)
})
