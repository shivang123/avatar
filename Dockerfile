# ── Stage 1: Build frontend ───────────────────────────────────────────────────
FROM node:22-slim AS frontend-builder

WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --prefer-offline

COPY frontend/ ./
RUN npm run build
# Output lands in /app/backend/dist (per vite.config.ts outDir)


# ── Stage 2: Python backend ───────────────────────────────────────────────────
FROM python:3.12-slim AS backend

WORKDIR /app/backend

# Install uv for fast dependency installation
RUN pip install --no-cache-dir uv

COPY backend/pyproject.toml backend/uv.lock* ./

# Install production dependencies
RUN uv pip install --system --no-cache-dir \
    openai-agents \
    "openai>=1.0" \
    "fastapi>=0.100" \
    "uvicorn[standard]" \
    itsdangerous \
    pydantic \
    python-dotenv \
    requests \
    supabase \
    limits \
    aiofiles \
    python-multipart

# Copy backend source
COPY backend/ ./

# Copy knowledge and design assets needed at runtime
COPY knowledge/ /app/knowledge/

# Copy built frontend from stage 1
COPY --from=frontend-builder /app/backend/dist ./dist

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
