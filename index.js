const { 
    default: makeWASocket, 
    useMultiFileAuthState, 
    DisconnectReason 
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

// 📦 BANCO DE DADOS DE CARGAS (Simulado)
const bancoCargas = {
    "med-9812": {
        item: "Insulina Humana (Carga Refrigerada)",
        destino: "Hospital Central",
        status: "🚚 Em rota de entrega",
        temperatura: "4°C (Estável)",
        clienteId: "558186861326@s.whatsapp.net", // Seu número de teste
        distanciaKm: 15
    },
    "med-3341": {
        item: "Antibióticos Amplos",
        destino: "Distribuidora Nordeste",
        status: "📦 Aguardando liberação",
        temperatura: "22°C",
        clienteId: "558188900025@s.whatsapp.net", // Seu outro número de teste
        distanciaKm: 45
    }
};

async function connectToWhatsApp() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');

    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false
    });

    // --- MONITORAMENTO DE CONEXÃO ---
    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('▼ Escaneie o QR Code abaixo com o seu WhatsApp:');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('🔄 Conexão fechada. Reconectando:', shouldReconnect);
            if (shouldReconnect) connectToWhatsApp();
        } else if (connection === 'open') {
            console.log('✅ Bot de Rastreamento Conectado com Sucesso!');
            
            // Inicia o Loop de Atualização Automática assim que o bot conecta
            iniciarLoopRastreamento(sock);
        }
    });

    sock.ev.on('creds.update', saveCreds);

    // --- CHATBOT: RESPOSTA A COMANDOS ---
    sock.ev.on('messages.upsert', async m => {
        if (m.type !== 'notify') return;

        const msg = m.messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid; 
        const messageText = msg.message.conversation || msg.message.extendedTextMessage?.text;

        if (!messageText) return;

        const command = messageText.trim().toLowerCase();

        // Menu Inicial
        if (command === '!ajuda' || command === 'oi' || command === 'ola') {
            const menu = `🏥 *SISTEMA DE RASTREAMENTO DE MEDICAMENTOS* 🏥\n\n` +
                         `Olá! Utilize um dos comandos utilitários abaixo:\n\n` +
                         `👉 *!rastrear ID_DA_CARGA* - Consulta o status atualizado.\n` +
                         `👉 *!status* - Resumo geral do painel logístico.\n\n` +
                         `_Exemplo: !rastrear med-9812_`;
            
            await sock.sendMessage(from, { text: menu });
            return;
        }

        // Comando de Rastreio Manual
        if (command.startsWith('!rastrear')) {
            const partes = messageText.split(' ');
            const idCarga = partes[1]?.toLowerCase();

            if (!idCarga) {
                await sock.sendMessage(from, { text: '❌ Informe o ID da carga. Exemplo: *!rastrear med-9812*' });
                return;
            }

            const carga = bancoCargas[idCarga];

            if (carga) {
                const relatorio = `📋 *RELATÓRIO DE CARGA: ${idCarga.toUpperCase()}*\n\n` +
                                  `📦 *Conteúdo:* ${carga.item}\n` +
                                  `📍 *Destino:* ${carga.destino}\n` +
                                  `📊 *Status:* ${carga.status}\n` +
                                  `🌡️ *Temperatura:* ${carga.temperatura}\n` +
                                  `🚗 *Distância Restante:* ${carga.distanciaKm} km`;
                
                await sock.sendMessage(from, { text: relatorio });
            } else {
                await sock.sendMessage(from, { text: `❌ ID *${idCarga.toUpperCase()}* não encontrado no sistema.` });
            }
            return;
        }

        // Resumo Geral
        if (command === '!status') {
            let resumo = `📈 *Painel Geral de Entregas Ativas*\n\n`;
            for (const id in bancoCargas) {
                resumo += `• *${id.toUpperCase()}*: ${bancoCargas[id].status} (${bancoCargas[id].distanciaKm}km restantes)\n`;
            }
            await sock.sendMessage(from, { text: resumo });
            return;
        }
    });
}

// --- ⏱️ LOOP DE RASTREAMENTO AUTOMÁTICO ---
function iniciarLoopRastreamento(sock) {
    console.log('⏱️ Sistema de checagem automática ativado.');

    // Altere de 10000 (10 segundos) para 600000 (10 minutos) em produção
    setInterval(async () => {
        console.log('🔍 Checando proximidade e rotas das cargas...');

        for (const id in bancoCargas) {
            const carga = bancoCargas[id];

            // Simula a aproximação diminuindo 2km a cada checagem
            if (carga.distanciaKm > 0) {
                carga.distanciaKm -= 2;
                if (carga.distanciaKm < 0) carga.distanciaKm = 0;
            }

            // Lógica de Alerta de Proximidade (Menos de 10km do destino)
            if (carga.distanciaKm <= 10 && carga.distanciaKm > 0) {
                const alertaProximidade = `⚠️ *ALERTA DE PROXIMIDADE DE CARGA* ⚠️\n\n` +
                                          `A carga de medicamentos *${id.toUpperCase()}* está se aproximando do destino!\n\n` +
                                          `📦 *Item:* ${carga.item}\n` +
                                          `📍 *Destino:* ${carga.destino}\n` +
                                          `🚗 *Distância:* ${carga.distanciaKm} km restantes.\n` +
                                          `🌡️ *Status Térmico:* ${carga.temperatura}`;

                try {
                    // Envia mensagem ativa para o número atrelado àquela carga específica
                    await sock.sendMessage(carga.clienteId, { text: alertaProximidade });
                    console.log(`📱 Notificação de proximidade enviada para ${carga.clienteId} referente à carga ${id}`);
                } catch (err) {
                    console.error(`❌ Erro ao enviar notificação automática:`, err);
                }
            }
        }
    }, 10000); // 10 segundos para teste rápido
}

// Inicializa a aplicação
connectToWhatsApp();