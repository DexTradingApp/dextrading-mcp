FROM node:24-alpine
WORKDIR /app
COPY package.json LICENSE README.md ./
COPY bin ./bin
COPY src ./src
USER node
ENTRYPOINT ["node", "/app/bin/dextrading-mcp.js"]
