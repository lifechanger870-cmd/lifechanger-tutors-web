import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// The site has two entry points:
//   public/index.html — the public landing page, served at "/"
//   app.html          — the React portal, served at /login, /register and /student/*
const APP_ROUTES = /^\/(login|register|student|admin|instructor|tutors|tutor|apply-tutor|verify|certificate)(\/|$|\?)/

// In `npm run dev`, send portal routes to app.html (vercel.json does the same in production).
function portalRoutes(): Plugin {
  return {
    name: 'portal-routes',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && APP_ROUTES.test(req.url)) req.url = '/app.html'
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), portalRoutes()],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  build: { rollupOptions: { input: path.resolve(__dirname, 'app.html') } },
})
