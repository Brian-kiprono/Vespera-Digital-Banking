# Deployment Guide (Vercel & Netlify)

## Architecture Compatibility Note

Vespera builds a static React/Vite bundle (`dist/`) paired with an Express REST API (`src/server/app.ts`).

- **Local & Long-Running Node Hosts (Render, Railway, Fly.io, VPS)**: Run `npm run build` and `npm start` (`tsx server.ts --prod`), using either local SQLite or PostgreSQL.
- **Vercel & Netlify (Serverless)**: Serverless functions have ephemeral filesystems; therefore, you **must** configure a hosted PostgreSQL database (`DATABASE_URL` from Neon or Supabase) in your provider environment variables.

## Deploying to Vercel

1. Push the repository to GitHub.
2. Import the project in Vercel.
3. Configure Environment Variables in Vercel Project Settings:
   - `DATABASE_URL`: `postgresql://...` (Neon / Supabase connection string)
   - `SESSION_SECRET`: 64-char hex secret (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `ADMIN_BOOTSTRAP_PASSCODE`: Strong secret passcode for claiming initial admin access
4. `vercel.json` automatically builds `dist/` and routes `/api/*` to `api/index.ts`.

## Deploying to Netlify

1. Push the repository to GitHub.
2. Import the repository in Netlify.
3. Set the same Environment Variables (`DATABASE_URL`, `SESSION_SECRET`, `ADMIN_BOOTSTRAP_PASSCODE`).
4. `netlify.toml` automatically runs `npm run build`, publishes `dist/`, and maps `/api/*` to `netlify/functions/api.ts`.

## Known Serverless Considerations

- Local avatar uploads (`STORAGE_DRIVER="local"`) write to the local filesystem, which is ephemeral in serverless functions. For persistent multi-instance avatar storage on Vercel/Netlify, wire an S3/Supabase Storage adapter in `src/server/storage/storageService.ts`.
