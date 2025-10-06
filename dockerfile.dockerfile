# 1. Usar uma imagem base oficial do Node.js
FROM node:18-slim

# 2. Definir o diretório de trabalho
WORKDIR /app

# 3. Copiar os arquivos de dependência
COPY package.json package-lock.json ./

# 4. Instalar as dependências de produção
RUN npm install --omit=dev

# 5. Copiar o resto do código da aplicação
COPY . .

# 6. Expor a porta que a aplicação irá rodar
EXPOSE 8000

# 7. Comando para iniciar a aplicação
CMD ["node", "index.js"]