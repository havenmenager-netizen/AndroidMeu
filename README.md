# Android Cloud Automático

Sistema completo para diagnóstico de infraestrutura Linux, provisionamento automatizado de ambiente Android virtual com **Redroid + Docker** e acesso remoto em tempo real pelo navegador.

## Funcionalidades Principais

1. **Diagnóstico Real do Servidor (`scripts/diagnose.py`)**
   - Identifica distribuição Linux, versão do kernel, arquitetura, vCPUs, RAM, disco, `/dev/kvm`, `/dev/binder`/`binderfs`, `PSI`, módulos Android e permissões Docker/privilegiadas.
   - Avalia compatibilidade com **Redroid** e **emulação por software (QEMU/TCG)** sem inventar compatibilidade nem mascarar erros.

2. **Instalação e Atualização Seguras (`scripts/install.sh`, `scripts/setup_redroid.sh`, `scripts/update.sh`)**
   - Verifica compatibilidade antes de alterar o sistema.
   - Configura limites de CPU, RAM e GPU (`host` quando há `/dev/dri`, `guest` quando CPU-only).
   - Preserva dados dos aplicativos, contas e configurações Android no volume persistente `android_cloud_persistent_data` e em `./data/android-data`.

3. **Painel Web & Controle Remoto (`server.ts` + React)**
   - Visualização da tela Android em tempo real via WebSocket (`/ws/screen`) conectado ao ADB (`screencap`).
   - Controle por mouse (clique e arrasto) e teclado + botões de navegação Android (`Voltar`, `Home`, `Recentes`, `Power`, `Volume`).
   - Upload e instalação direta de arquivos `.apk`.

4. **API REST Protegida por Autenticação**
   Todos os endpoints exigem `Authorization: Bearer <token>` (ou `X-API-Key` quando `ADMIN_PASSCODE` está definido):
   - `GET /status` — Estado do container Android, conexão ADB, armazenamento persistente e limites ativos
   - `GET /system` — Telemetria completa de hardware, kernel, KVM, Binder, GPU e privilégios
   - `GET /compatibility` — Matriz de compatibilidade para Redroid e fallback por software
   - `POST /android/start` — Inicia o container Redroid (bloqueia com `422` se o host for incompatível)
   - `POST /android/stop` — Para o container preservando os dados
   - `POST /android/restart` — Reinicia o container preservando os dados
   - `POST /android/install-apk` — Upload multipart (`campo: apk`) e instalação via `adb install -r`
   - `GET /android/logs` — Logs do container Redroid ou diagnóstico do gerenciador

## Execução Rápida

```bash
# 1. Executar diagnóstico antes de instalar
python3 scripts/diagnose.py

# 2. Instalar dependências e configurar ambiente (em host Linux compatível)
bash scripts/install.sh

# 3. Iniciar o painel e API na porta 3000
npm install
npm run dev
```

Consulte também o [Guia para Lightning AI Studio](docs/LIGHTNING_AI_GUIDE.md).

## Testes e Validação

```bash
python3 -m unittest discover -s tests -p "test_*.py" -v
npm run lint
npm test
npm run build
```
