# Guia de Instalação no Lightning AI Studio

Este guia descreve como executar o **Android Cloud Automático** dentro de um Studio Linux no **Lightning AI** (`https://platform.lightning.ai`), respeitando integralmente as capacidades reais do ambiente.

## 1. Clonar o repositório no Studio

No terminal (ou sessão SSH) do seu Lightning AI Studio:

```bash
git clone <URL_DO_SEU_REPOSITORIO>
cd <NOME_DO_REPOSITORIO>
```

## 2. Executar o diagnóstico completo antes de instalar

Nunca tente iniciar containers Android sem antes inspecionar o kernel, Binder, KVM e permissões do Studio:

```bash
python3 scripts/diagnose.py
```

O diagnóstico verifica em tempo real:
- Distribuição Linux e versão do kernel
- Arquitetura (`x86_64` / `aarch64`), vCPUs, RAM e espaço livre
- Disponibilidade de `/dev/kvm` e flags de virtualização
- Dispositivos Binder (`/dev/binder`, `/dev/binderfs`), `PSI` (`/proc/pressure/cpu`) e módulos `binder_linux` / `ashmem_linux`
- Disponibilidade do daemon Docker e permissão para containers privilegiados

### Cenários comuns no Lightning AI Studio

1. **Studio com Docker + privilégios `sudo` + kernel Linux compatível (Binder / `binderfs`):**
   - O diagnóstico indicará `compatible` ou `needs_setup`.
   - Execute:
     ```bash
     bash scripts/install.sh
     ```
2. **Studio sem `/dev/dri` (CPU-only):**
   - O script configura automaticamente `REDROID_GPU_MODE=guest` (renderização por software no Redroid).
3. **Studio em container restrito (sem daemon Docker, sem `/dev/binder` e sem `binder_linux`):**
   - O diagnóstico exibirá exatamente os bloqueios (`status: incompatible`).
   - O sistema **não tenta contornar restrições do kernel** nem simula um Android falso. Nesse caso, utilize uma máquina com Docker privilegiado e suporte a `binder_linux` / `binderfs`.

## 3. Iniciar o Painel Web e a API REST

```bash
npm install
cp .env.example .env
# Defina ADMIN_PASSCODE no .env (ou configure na primeira abertura do painel)
npm run dev
```

O painel ficará disponível na porta `3000`. No Lightning AI, exponha a porta `3000` pela aba **Port Viewer / Plugins** ou via túnel SSH:

```bash
ssh -L 3000:localhost:3000 <seu-studio-ssh>
```

## 4. Atualizações futuras sem perder dados

Ao atualizar o projeto via GitHub, execute sempre:

```bash
bash scripts/update.sh
```

Esse script faz `git pull --ff-only`, recompila o painel e **nunca** remove o volume `android_cloud_persistent_data` nem o diretório `./data/android-data`.
