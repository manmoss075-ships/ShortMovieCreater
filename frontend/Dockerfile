FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 5173

# 起動時に npm install を挟み、package.json の変更を node_modules ボリュームへ反映する
CMD ["sh", "-c", "npm install && npm run dev -- --host 0.0.0.0"]
