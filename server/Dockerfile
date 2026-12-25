# 第 1 阶段：安装全部依赖并编译
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# 先只复制依赖清单。代码改了但依赖没变时，Docker 会直接用缓存，不用重新安装
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# 第 2 阶段：只带走运行需要的东西，镜像更小，也更安全
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
# 不用管理员身份运行
USER node
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3001/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
