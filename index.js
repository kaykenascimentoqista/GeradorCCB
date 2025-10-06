// index.js
const express = require('express');
const axios = require('axios');
const fs = require('fs').promises; // Usamos a versão baseada em Promises do File System
const path = require('path');
require('dotenv').config(); // Carrega as variáveis do arquivo .env

// --- CONFIGURAÇÕES A PARTIR DAS VARIÁVEIS DE AMBIENTE ---
const {
  BASE_API_URL,
  CLIENT_ID,
  CLIENT_SECRET,
  API_USERNAME,
  API_PASSWORD,
  LOCAL_OUTPUT_DIR
} = process.env;

// Validação para garantir que todas as variáveis necessárias foram definidas
if (!BASE_API_URL || !CLIENT_SECRET || !API_USERNAME || !API_PASSWORD || !LOCAL_OUTPUT_DIR) {
  throw new Error("Uma ou mais variáveis de ambiente necessárias não foram definidas. Verifique seu arquivo .env.");
}

// --- CONFIGURAÇÕES FIXAS ---
const API_PATH = "/apiws/FIApiAutFormalizacaoProposta";
const AUTH_ENDPOINT = `${API_PATH}/oauth/token`;
const DOCUMENT_ENDPOINT = `${API_PATH}/FormalizacaoProposta/EmissaoDocumentoPorProposta`;
const NOME_TECNICO_DOCUMENTO = "CCBASTEBA"; // Ajuste conforme necessário

// --- SETUP DA APLICAÇÃO EXPRESS ---
const app = express();
app.use(express.json()); // Middleware para interpretar o corpo das requisições como JSON
const PORT = process.env.PORT || 8000;

// Cache em memória para o token de acesso
let tokenCache = {
  accessToken: null,
  expiresAt: 0, // A data de expiração será armazenada em milissegundos
};

// Função para obter um token de acesso
async function getAccessToken() {
  console.log("Obtendo um novo token de acesso...");
  const authUrl = `${BASE_API_URL}${AUTH_ENDPOINT}`;
  
  // A API espera 'x-www-form-urlencoded', então formatamos os dados
  const authData = new URLSearchParams();
  authData.append('grant_type', 'filicenca');
  authData.append('client_id', CLIENT_ID);
  authData.append('client_secret', CLIENT_SECRET);
  authData.append('username', API_USERNAME);
  authData.append('password', API_PASSWORD);

  try {
    const response = await axios.post(authUrl, authData, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });

    const { access_token, expires_in } = response.data;
    // Armazenamos o tempo de expiração em milissegundos, com 60s de margem
    tokenCache.expiresAt = Date.now() + (expires_in * 1000) - 60000;
    tokenCache.accessToken = access_token;
    
    console.log("Novo token de acesso obtido com sucesso.");
    return access_token;
  } catch (error) {
    console.error("Falha ao obter o token de acesso:", error.response?.data || error.message);
    // Lançamos o erro para que a função chamadora possa tratá-lo
    throw new Error("Não foi possível autenticar com a API externa.");
  }
}

// Função para obter um token válido (do cache ou um novo)
async function getValidToken() {
  if (tokenCache.accessToken && Date.now() < tokenCache.expiresAt) {
    console.log("Usando token de acesso do cache.");
    return tokenCache.accessToken;
  }
  return getAccessToken();
}

// --- ENDPOINT PRINCIPAL ---
app.post('/processar-proposta', async (req, res) => {
  const { numero_proposta } = req.body;

  if (!numero_proposta) {
    return res.status(400).json({ error: "O campo 'numero_proposta' é obrigatório." });
  }

  console.log(`Iniciando processamento para a proposta: ${numero_proposta}`);

  try {
    // 1. Obter token
    let accessToken = await getValidToken();

    // 2. Buscar o documento
    const documentUrl = `${BASE_API_URL}${DOCUMENT_ENDPOINT}`;
    const payload = {
      NumeroProposta: numero_proposta,
      NomeTecnico: NOME_TECNICO_DOCUMENTO,
      Formato: "PDF",
    };
    
    let apiResponse;
    try {
        apiResponse = await axios.post(documentUrl, payload, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
    } catch (error) {
        // Se o erro for 401 (Não Autorizado), o token pode ter expirado no servidor.
        if (error.response?.status === 401) {
            console.warn("Recebido status 401. Forçando renovação do token e tentando novamente.");
            accessToken = await getAccessToken(); // Pega um novo token
            apiResponse = await axios.post(documentUrl, payload, {
                headers: { 'Authorization': `Bearer ${accessToken}` }
            });
        } else {
            // Se for outro erro, lançamos para o bloco catch principal
            throw error;
        }
    }

    const base64Content = apiResponse.data.Documento;
    if (!base64Content) {
      return res.status(400).json({ error: "Conteúdo Base64 não encontrado na resposta da API." });
    }

    // 3. Decodificar e salvar o arquivo
    const outputFilename = `${numero_proposta}_CCB.pdf`;
    const finalFilePath = path.join(LOCAL_OUTPUT_DIR, outputFilename);
    const pdfBuffer = Buffer.from(base64Content, 'base64');
    
    // Garante que o diretório exista
    await fs.mkdir(LOCAL_OUTPUT_DIR, { recursive: true });
    // Salva o arquivo
    await fs.writeFile(finalFilePath, pdfBuffer);

    console.log(`Arquivo '${outputFilename}' salvo com sucesso em '${LOCAL_OUTPUT_DIR}'.`);
    
    return res.status(200).json({
      status: "sucesso",
      message: `Documento salvo em: ${finalFilePath}`,
    });

  } catch (error) {
    console.error("Erro no processamento da proposta:", error.response?.data || error.message);
    return res.status(500).json({
      error: "Ocorreu um erro interno no servidor.",
      detail: error.response?.data || error.message
    });
  }
});

// Endpoint de verificação de saúde
app.get('/health', (req, res) => {
  res.status(200).json({ status: "ok" });
});

// Inicia o servidor
app.listen(PORT, () => {
  console.log(`Serviço rodando na porta ${PORT}`);
});