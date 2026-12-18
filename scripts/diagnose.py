#!/usr/bin/env python3
"""
Diagnóstico completo de ambiente Linux para Android Cloud Automático.
Detecta distribuição, kernel, arquitetura, RAM, CPU, disco, KVM, Binder,
módulos Android, permissões de container privilegiado e compatibilidade
com Redroid ou alternativas de emulação por software.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import platform
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def run_cmd(cmd: List[str], timeout: int = 5) -> Tuple[int, str, str]:
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except FileNotFoundError:
        return 127, "", f"Comando não encontrado: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"Tempo esgotado ao executar: {' '.join(cmd)}"
    except Exception as exc:
        return 1, "", str(exc)


def read_text_safe(path: str) -> str:
    try:
        return Path(path).read_text(encoding="utf-8", errors="ignore")
    except Exception:
        return ""


def get_os_and_kernel() -> Dict[str, Any]:
    os_release_raw = read_text_safe("/etc/os-release")
    distro_name = platform.system()
    distro_id = "unknown"
    distro_version = ""

    for line in os_release_raw.splitlines():
        if line.startswith("PRETTY_NAME="):
            distro_name = line.split("=", 1)[1].strip().strip('"')
        elif line.startswith("ID="):
            distro_id = line.split("=", 1)[1].strip().strip('"')
        elif line.startswith("VERSION_ID="):
            distro_version = line.split("=", 1)[1].strip().strip('"')

    kernel_release = platform.release()
    kernel_version = platform.version()
    kernel_lower = f"{kernel_release} {kernel_version}".lower()

    is_gvisor = "gvisor" in kernel_lower
    is_wsl = "microsoft" in kernel_lower or "wsl" in kernel_lower
    in_container = (
        Path("/.dockerenv").exists()
        or is_gvisor
        or "docker" in read_text_safe("/proc/1/cgroup")
        or "kubepods" in read_text_safe("/proc/1/cgroup")
    )

    is_lightning_ai = bool(
        os.environ.get("LIGHTNING_CLOUD_PROJECT_ID")
        or os.environ.get("LIGHTNING_STUDIO_ID")
        or Path("/teamspace").exists()
    )

    major_minor = (0, 0)
    parts = kernel_release.split("-")[0].split(".")
    try:
        major_minor = (int(parts[0]), int(parts[1]))
    except (IndexError, ValueError):
        pass

    return {
        "distro": distro_name,
        "distroId": distro_id,
        "distroVersion": distro_version,
        "kernelRelease": kernel_release,
        "kernelVersion": kernel_version,
        "kernelMajor": major_minor[0],
        "kernelMinor": major_minor[1],
        "isGvisor": is_gvisor,
        "isWsl": is_wsl,
        "inContainer": in_container,
        "isLightningAI": is_lightning_ai,
    }


def get_cpu_info() -> Dict[str, Any]:
    arch = platform.machine()
    cpu_count = os.cpu_count() or 1
    cpuinfo = read_text_safe("/proc/cpuinfo")

    model_name = "Desconhecido"
    flags: List[str] = []
    for line in cpuinfo.splitlines():
        if line.lower().startswith("model name") and model_name == "Desconhecido":
            model_name = line.split(":", 1)[1].strip()
        elif line.lower().startswith("flags") or line.lower().startswith("features"):
            flags = line.split(":", 1)[1].strip().split()
            break

    has_vmx = "vmx" in flags
    has_svm = "svm" in flags
    supported_redroid_arch = arch in ("x86_64", "amd64", "aarch64", "arm64")

    return {
        "architecture": arch,
        "cores": cpu_count,
        "model": model_name,
        "virtualizationFlags": {
            "vmx": has_vmx,
            "svm": has_svm,
            "hardwareVirtSupported": has_vmx or has_svm,
        },
        "supportedRedroidArch": supported_redroid_arch,
    }


def get_memory_info() -> Dict[str, Any]:
    meminfo = read_text_safe("/proc/meminfo")
    values_kb: Dict[str, int] = {}
    for line in meminfo.splitlines():
        if ":" not in line:
            continue
        key, rest = line.split(":", 1)
        tokens = rest.strip().split()
        if tokens and tokens[0].isdigit():
            values_kb[key] = int(tokens[0])

    total_mb = round(values_kb.get("MemTotal", 0) / 1024)
    available_mb = round(values_kb.get("MemAvailable", values_kb.get("MemFree", 0)) / 1024)
    swap_total_mb = round(values_kb.get("SwapTotal", 0) / 1024)

    return {
        "totalMb": total_mb,
        "availableMb": available_mb,
        "totalGb": round(total_mb / 1024, 2),
        "availableGb": round(available_mb / 1024, 2),
        "swapTotalMb": swap_total_mb,
    }


def get_disk_info(target_path: str = ".") -> Dict[str, Any]:
    usage = shutil.disk_usage(target_path)
    root_usage = shutil.disk_usage("/")
    return {
        "workspacePath": str(Path(target_path).resolve()),
        "totalGb": round(usage.total / (1024 ** 3), 2),
        "usedGb": round(usage.used / (1024 ** 3), 2),
        "freeGb": round(usage.free / (1024 ** 3), 2),
        "rootFreeGb": round(root_usage.free / (1024 ** 3), 2),
    }


def get_kvm_info(cpu_info: Dict[str, Any]) -> Dict[str, Any]:
    kvm_path = Path("/dev/kvm")
    exists = kvm_path.exists()
    readable = os.access("/dev/kvm", os.R_OK) if exists else False
    writable = os.access("/dev/kvm", os.W_OK) if exists else False

    return {
        "devicePresent": exists,
        "readable": readable,
        "writable": writable,
        "usable": exists and readable and writable,
        "cpuFlagsPresent": cpu_info["virtualizationFlags"]["hardwareVirtSupported"],
        "reason": (
            "KVM disponível com permissão de leitura e escrita"
            if (exists and readable and writable)
            else (
                "/dev/kvm existe, mas sem permissão de acesso R/W para o usuário atual"
                if exists
                else "Dispositivo /dev/kvm ausente neste ambiente"
            )
        ),
    }


def get_binder_and_android_modules(os_info: Dict[str, Any]) -> Dict[str, Any]:
    devices = {
        "binder": Path("/dev/binder").exists(),
        "hwbinder": Path("/dev/hwbinder").exists(),
        "vndbinder": Path("/dev/vndbinder").exists(),
        "binderfs": Path("/dev/binderfs").exists(),
        "ashmem": Path("/dev/ashmem").exists(),
    }

    filesystems = read_text_safe("/proc/filesystems")
    binderfs_in_proc_fs = "binder" in filesystems

    psi_supported = Path("/proc/pressure/cpu").exists()
    proc_modules = read_text_safe("/proc/modules")

    loaded_modules = {
        "binder_linux": "binder_linux" in proc_modules,
        "ashmem_linux": "ashmem_linux" in proc_modules,
        "overlay": "overlay" in proc_modules,
    }

    modprobe_bin = shutil.which("modprobe")
    modinfo_bin = shutil.which("modinfo")
    available_modules = {
        "binder_linux": False,
        "ashmem_linux": False,
    }
    if modinfo_bin:
        for mod in ("binder_linux", "ashmem_linux"):
            rc, _, _ = run_cmd([modinfo_bin, mod])
            available_modules[mod] = rc == 0

    kernel_configs: Dict[str, Optional[str]] = {
        "CONFIG_ANDROID_BINDER_IPC": None,
        "CONFIG_ANDROID_BINDERFS": None,
        "CONFIG_ASHMEM": None,
        "CONFIG_PSI": None,
    }
    config_candidates = [f"/boot/config-{os_info['kernelRelease']}", "/proc/config.gz"]
    for cand in config_candidates:
        p = Path(cand)
        if not p.exists():
            continue
        try:
            content = (
                gzip.open(p, "rt", encoding="utf-8", errors="ignore").read()
                if cand.endswith(".gz")
                else p.read_text(encoding="utf-8", errors="ignore")
            )
            for line in content.splitlines():
                for key in kernel_configs:
                    if line.startswith(f"{key}=") or line.startswith(f"# {key} is not set"):
                        kernel_configs[key] = line
            break
        except Exception:
            pass

    binder_ready = (
        (devices["binder"] and devices["hwbinder"] and devices["vndbinder"])
        or devices["binderfs"]
        or binderfs_in_proc_fs
    )

    return {
        "devices": devices,
        "binderfsSupported": binderfs_in_proc_fs,
        "psiSupported": psi_supported,
        "loadedModules": loaded_modules,
        "availableModules": available_modules,
        "modprobeAvailable": bool(modprobe_bin),
        "kernelConfigs": kernel_configs,
        "binderReady": binder_ready,
    }


def get_gpu_info() -> Dict[str, Any]:
    dri_path = Path("/dev/dri")
    dri_nodes = [p.name for p in dri_path.iterdir()] if dri_path.exists() else []
    has_render_node = any(n.startswith("renderD") for n in dri_nodes)
    nvidia_rc, nvidia_out, _ = run_cmd(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"])

    return {
        "driNodes": dri_nodes,
        "hasHardwareDri": has_render_node,
        "nvidiaGpu": nvidia_out if nvidia_rc == 0 and nvidia_out else None,
        "recommendedRedroidGpuMode": "host" if has_render_node else "guest",
    }


def get_container_and_privileges(os_info: Dict[str, Any]) -> Dict[str, Any]:
    uid = os.geteuid()
    is_root = uid == 0
    sudo_bin = shutil.which("sudo")
    passwordless_sudo = False
    if not is_root and sudo_bin:
        rc, _, _ = run_cmd([sudo_bin, "-n", "true"], timeout=2)
        passwordless_sudo = rc == 0

    cap_eff_hex = ""
    has_cap_sys_admin = False
    for line in read_text_safe("/proc/self/status").splitlines():
        if line.startswith("CapEff:"):
            cap_eff_hex = line.split(":", 1)[1].strip()
            try:
                cap_val = int(cap_eff_hex, 16)
                # CAP_SYS_ADMIN is bit 21
                has_cap_sys_admin = bool(cap_val & (1 << 21))
            except ValueError:
                pass
            break

    docker_bin = shutil.which("docker")
    docker_version = None
    docker_compose_available = False
    docker_daemon_running = False
    docker_error = None
    docker_sock_exists = Path("/var/run/docker.sock").exists()

    if docker_bin:
        rc, out, _ = run_cmd([docker_bin, "--version"])
        if rc == 0:
            docker_version = out
        crc, _, _ = run_cmd([docker_bin, "compose", "version"])
        docker_compose_available = crc == 0
        irc, _, ierr = run_cmd([docker_bin, "info", "--format", "{{.ServerVersion}}"], timeout=5)
        docker_daemon_running = irc == 0
        if irc != 0:
            docker_error = ierr or "Daemon Docker inacessível"
    else:
        docker_error = "Binário docker não instalado"

    adb_bin = shutil.which("adb")
    qemu_bin = shutil.which("qemu-system-x86_64") or shutil.which("qemu-system-aarch64")

    privileged_containers_possible = (
        not os_info["isGvisor"]
        and (docker_daemon_running or is_root or passwordless_sudo)
        and (has_cap_sys_admin or docker_daemon_running or is_root or passwordless_sudo)
    )

    return {
        "uid": uid,
        "isRoot": is_root,
        "sudoAvailable": bool(sudo_bin),
        "passwordlessSudo": passwordless_sudo,
        "capEff": cap_eff_hex,
        "hasCapSysAdmin": has_cap_sys_admin,
        "dockerInstalled": bool(docker_bin),
        "dockerVersion": docker_version,
        "dockerComposeAvailable": docker_compose_available,
        "dockerSocketExists": docker_sock_exists,
        "dockerDaemonRunning": docker_daemon_running,
        "dockerError": docker_error,
        "adbInstalled": bool(adb_bin),
        "qemuInstalled": bool(qemu_bin),
        "privilegedContainersPossible": privileged_containers_possible,
    }


def evaluate_compatibility(
    os_info: Dict[str, Any],
    cpu: Dict[str, Any],
    mem: Dict[str, Any],
    disk: Dict[str, Any],
    kvm: Dict[str, Any],
    android: Dict[str, Any],
    priv: Dict[str, Any],
    gpu: Dict[str, Any],
) -> Dict[str, Any]:
    blockers: List[str] = []
    warnings: List[str] = []
    setup_actions: List[str] = []

    if os_info["isGvisor"]:
        blockers.append(
            "Ambiente rodando sob sandbox gVisor (kernel virtualizado restrito): não suporta módulos Binder do kernel, Docker privilegiado nem KVM."
        )

    if not cpu["supportedRedroidArch"]:
        blockers.append(f"Arquitetura {cpu['architecture']} não é suportada pelo Redroid (requer x86_64 ou aarch64).")

    if mem["totalMb"] < 2048:
        blockers.append(f"RAM insuficiente ({mem['totalGb']} GB). Mínimo absoluto de 2 GB; recomendado 4 GB+.")
    elif mem["totalMb"] < 3800:
        warnings.append(f"RAM limitada ({mem['totalGb']} GB). Recomendado >= 4 GB para jogos e fluidez.")

    if disk["freeGb"] < 6.0:
        blockers.append(f"Espaço livre em disco insuficiente ({disk['freeGb']} GB). Mínimo de 6 GB; recomendado 15 GB+.")
    elif disk["freeGb"] < 15.0:
        warnings.append(f"Espaço em disco moderado ({disk['freeGb']} GB). Recomendado >= 15 GB para imagens + APKs.")

    if not priv["dockerInstalled"]:
        if os_info["isGvisor"] or (not priv["isRoot"] and not priv["passwordlessSudo"]):
            blockers.append("Docker não instalado e usuário atual não possui privilégios root/sudo sem senha para instalá-lo automaticamente.")
        else:
            setup_actions.append("Instalar Docker Engine e Docker Compose plugin.")
    elif not priv["dockerDaemonRunning"]:
        if os_info["isGvisor"] or (not priv["isRoot"] and not priv["passwordlessSudo"]):
            blockers.append(f"Daemon Docker indisponível ({priv['dockerError']}).")
        else:
            setup_actions.append("Iniciar serviço Docker (systemctl/service docker start) e ajustar permissão do usuário.")

    if not android["binderReady"]:
        can_load_binder = (
            not os_info["isGvisor"]
            and (priv["isRoot"] or priv["passwordlessSudo"])
            and (android["availableModules"]["binder_linux"] or os_info["kernelMajor"] >= 5)
        )
        if can_load_binder:
            setup_actions.append("Carregar módulo binder_linux ou montar binderfs em /dev/binderfs.")
        else:
            blockers.append(
                "Dispositivos Binder (/dev/binder, /dev/binderfs) indisponíveis e sem suporte/permissão de kernel para carregá-los."
            )

    if not android["psiSupported"]:
        warnings.append(
            "PSI (/proc/pressure/cpu) ausente no kernel. Em kernels sem CONFIG_PSI=y, será necessário iniciar Redroid com androidboot.redroid_psi=0 (ou kernel >= 4.20 com PSI)."
        )

    if not gpu["hasHardwareDri"]:
        warnings.append(
            "Nenhuma GPU /dev/dri detectada. Redroid usará renderização por software (androidboot.redroid_gpu_mode=guest)."
        )

    if not kvm["usable"]:
        warnings.append(
            f"KVM indisponível ({kvm['reason']}). Redroid não exige KVM (usa containers nativos + Binder), mas emuladores baseados em VM (QEMU/AVD) não terão aceleração por hardware."
        )

    if blockers:
        redroid_status = "incompatible"
        redroid_summary = "Ambiente incompatível para executar Redroid diretamente devido às restrições detectadas."
    elif setup_actions:
        redroid_status = "needs_setup"
        redroid_summary = "Hardware/kernel elegíveis para Redroid, mas requer instalação ou preparação prévia."
    else:
        redroid_status = "compatible"
        redroid_summary = "Ambiente pronto para executar Redroid via Docker."

    # Software fallback evaluation (QEMU TCG / docker-android without KVM)
    fallback_blockers: List[str] = []
    if os_info["isGvisor"]:
        fallback_blockers.append("Sandbox gVisor impede nested virtualization, execução de daemon Docker e módulos de rede TUN/TAP.")
    if not priv["dockerDaemonRunning"] and not priv["qemuInstalled"]:
        fallback_blockers.append("Nem Docker daemon nem QEMU estão disponíveis para executar emulador em software.")
    if mem["totalMb"] < 3500:
        fallback_blockers.append(f"Emulação completa por software (QEMU TCG) exige pelo menos 4 GB de RAM (atual: {mem['totalGb']} GB).")
    if disk["freeGb"] < 12.0:
        fallback_blockers.append(f"Emulação QEMU/SDK exige >= 12 GB livres em disco (atual: {disk['freeGb']} GB).")

    if fallback_blockers:
        fallback_status = "incompatible"
        fallback_summary = "Alternativa por software também bloqueada pelas restrições atuais do ambiente."
    else:
        fallback_status = "available_slow"
        fallback_summary = (
            "Emulação por software (QEMU TCG / SwiftShader) tecnicamente executável, porém com desempenho muito reduzido (inadequada para jogos 3D)."
        )

    return {
        "redroid": {
            "status": redroid_status,
            "compatible": redroid_status == "compatible",
            "canAutoInstall": redroid_status in ("compatible", "needs_setup"),
            "summary": redroid_summary,
            "blockers": blockers,
            "warnings": warnings,
            "requiredSetupActions": setup_actions,
        },
        "softwareFallback": {
            "status": fallback_status,
            "compatible": fallback_status != "incompatible",
            "summary": fallback_summary,
            "blockers": fallback_blockers,
        },
    }


def collect_full_diagnostic(workspace: str = ".") -> Dict[str, Any]:
    os_info = get_os_and_kernel()
    cpu = get_cpu_info()
    memory = get_memory_info()
    disk = get_disk_info(workspace)
    kvm = get_kvm_info(cpu)
    android = get_binder_and_android_modules(os_info)
    gpu = get_gpu_info()
    privileges = get_container_and_privileges(os_info)
    compatibility = evaluate_compatibility(os_info, cpu, memory, disk, kvm, android, privileges, gpu)

    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "os": os_info,
        "cpu": cpu,
        "memory": memory,
        "disk": disk,
        "kvm": kvm,
        "androidKernel": android,
        "gpu": gpu,
        "privileges": privileges,
        "compatibility": compatibility,
    }


def print_human_report(report: Dict[str, Any]) -> None:
    os_i = report["os"]
    cpu = report["cpu"]
    mem = report["memory"]
    disk = report["disk"]
    kvm = report["kvm"]
    ak = report["androidKernel"]
    priv = report["privileges"]
    gpu = report["gpu"]
    comp = report["compatibility"]

    print("=== Diagnóstico de Ambiente — Android Cloud Automático ===")
    print(f"Sistema        : {os_i['distro']} | Kernel {os_i['kernelRelease']}")
    print(f"Ambiente       : Container={os_i['inContainer']} | gVisor={os_i['isGvisor']} | LightningAI={os_i['isLightningAI']}")
    print(f"CPU            : {cpu['architecture']} | {cpu['cores']} vCPUs | {cpu['model']}")
    print(f"RAM            : {mem['availableGb']} GB disponíveis / {mem['totalGb']} GB totais")
    print(f"Disco          : {disk['freeGb']} GB livres / {disk['totalGb']} GB totais")
    print(f"KVM            : {'OK' if kvm['usable'] else 'INDISPONÍVEL'} ({kvm['reason']})")
    print(f"Binder / PSI   : Binder={ak['binderReady']} | binderfs={ak['binderfsSupported']} | PSI={ak['psiSupported']}")
    print(f"GPU / DRI      : {gpu['recommendedRedroidGpuMode']} (nodes={gpu['driNodes'] or 'nenhum'})")
    print(f"Privilégios    : UID={priv['uid']} | sudo={priv['passwordlessSudo']} | Docker={priv['dockerDaemonRunning']} | Privilegiado={priv['privilegedContainersPossible']}")
    print()
    print(f"[Redroid] Status: {comp['redroid']['status']} — {comp['redroid']['summary']}")
    for b in comp["redroid"]["blockers"]:
        print(f"  [BLOQUEIO] {b}")
    for w in comp["redroid"]["warnings"]:
        print(f"  [AVISO]    {w}")
    for a in comp["redroid"]["requiredSetupActions"]:
        print(f"  [AÇÃO]     {a}")
    print()
    print(f"[Fallback Software] Status: {comp['softwareFallback']['status']} — {comp['softwareFallback']['summary']}")
    for b in comp["softwareFallback"]["blockers"]:
        print(f"  [BLOQUEIO] {b}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Diagnóstico de compatibilidade Android Cloud.")
    parser.add_argument("--json", action="store_true", help="Saída em formato JSON")
    parser.add_argument("--workspace", default=".", help="Caminho do workspace")
    args = parser.parse_args()

    report = collect_full_diagnostic(args.workspace)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_human_report(report)

    return 0


if __name__ == "__main__":
    sys.exit(main())
