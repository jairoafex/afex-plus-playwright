/**
 * Qué plus-web está respondiendo en BASE_URL (por defecto http://localhost:3000/) y si trae los últimos cambios. SOLO LECTURA: nunca levanta,
 * reinicia ni cambia de rama el front (lo levanta el usuario); no hace `git fetch`, `pull` ni `checkout`.
 *
 *   npm run front:check                       rama, commit, cambios locales y si coincide con el remoto de su rama
 *   npm run front:check -- --expect feature/AGR-13030-b   exige esa rama (o ese commit); sale con código 1 si no coincide
 *   npm run front:check -- --serves src/…/CollectView.store.ts:collectionAmountCLP   comprueba por HTTP que el servidor entrega ese texto
 *   npm run front:check -- --offline          sin consultar el remoto
 *
 * Cómo lo averigua:
 *  1. GET a BASE_URL (¿responde?).
 *  2. Si es local, busca el proceso que escucha en ese puerto (`ss`/`lsof`) y toma su directorio (`/proc/<pid>/cwd`): ese es el repo que sirve Vite.
 *     Otro directorio: `PLUS_WEB_DIR=/ruta/a/plus-web`.
 *  3. En ese repo: rama, commit, cambios sin commit y `git ls-remote origin <rama>` (solo lectura) para ver si el commit local es el del remoto.
 *  4. Opcional (`--serves`): pide a Vite el archivo y busca el texto. Es la prueba definitiva de qué código se está sirviendo, sea cual sea la rama.
 * `npm run tags` lo corre antes de cada ejecución con UI: avisa y deja la versión en el reporte de la corrida (no bloquea, salvo con `--front`).
 */
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import { env } from "../utils/config/env";

export type RemoteState = "al-dia" | "atrasado" | "adelantado" | "divergido" | "desconocido";

export interface FrontInfo {
  url: string;
  reachable: boolean;
  status?: number;
  /** Repo que sirve el front (null: no se pudo determinar, p. ej. front remoto). */
  dir?: string;
  branch?: string;
  commit?: string;
  date?: string;
  subject?: string;
  /** Archivos con cambios sin commit (el servidor de desarrollo los sirve igual). */
  dirty?: number;
  remote?: RemoteState;
  remoteCommit?: string;
  behind?: number;
  ahead?: number;
  /** Resultado de `--serves`: archivo, texto y cuántas veces apareció en lo que entrega el servidor. */
  serves?: { file: string; text: string; found: number }[];
  /** Avisos legibles (qué falta o qué no coincide). */
  notes: string[];
}

function git(dir: string, args: string[], timeoutMs = 10_000): string {
  return execFileSync("git", ["--no-optional-locks", "-C", dir, ...args], { encoding: "utf8", timeout: timeoutMs, stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** PID que escucha en un puerto local, o undefined. */
function listenerPid(port: string): number | undefined {
  const tries: [string, string[], RegExp][] = [
    ["ss", ["-ltnp", `sport = :${port}`], /pid=(\d+)/],
    ["lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], /^(\d+)/m],
  ];
  for (const [cmd, args, re] of tries) {
    try {
      const out = execFileSync(cmd, args, { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });
      const m = re.exec(out);
      if (m) return Number(m[1]);
    } catch {
      /* comando ausente o sin permiso: se prueba el siguiente */
    }
  }
  return undefined;
}

function isLocal(host: string): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]", os.hostname()].includes(host);
}

export async function readFront(options: { remote?: boolean; serves?: string[]; baseUrl?: string } = {}): Promise<FrontInfo> {
  const url = options.baseUrl ?? env.baseUrl;
  const info: FrontInfo = { url, reachable: false, notes: [] };

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    info.reachable = res.ok;
    info.status = res.status;
    if (!res.ok) info.notes.push(`${url} respondió ${res.status}.`);
  } catch (error) {
    info.notes.push(`${url} no responde (${error instanceof Error ? error.message : String(error)}). Lo levanta el usuario; este repo nunca lo levanta.`);
  }

  // Repo que sirve el front
  const parsed = new URL(url);
  let dir = process.env.PLUS_WEB_DIR?.trim() || undefined;
  if (!dir && info.reachable && isLocal(parsed.hostname)) {
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    const pid = listenerPid(port);
    if (pid) {
      try {
        dir = fs.readlinkSync(`/proc/${pid}/cwd`);
      } catch {
        info.notes.push(`Escucha el proceso ${pid} en el puerto ${port}, pero no se pudo leer su directorio (¿no es Linux?). Define PLUS_WEB_DIR.`);
      }
    } else {
      info.notes.push(`No se encontró el proceso que escucha en el puerto ${port}. Define PLUS_WEB_DIR para ver su rama y commit.`);
    }
  } else if (!dir && info.reachable) {
    info.notes.push("El front no es local: solo se comprobó que responde. Define PLUS_WEB_DIR para ver su rama y commit.");
  }

  if (dir) {
    try {
      git(dir, ["rev-parse", "--git-dir"]);
      info.dir = dir;
      info.branch = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
      const [commit, date, ...subject] = git(dir, ["log", "-1", "--format=%h%x09%cI%x09%s", "--abbrev=8"]).split("\t");
      info.commit = commit;
      info.date = date;
      info.subject = subject.join("\t");
      info.dirty = git(dir, ["status", "--porcelain"]).split("\n").filter(Boolean).length;
      if (info.dirty) info.notes.push(`Hay ${info.dirty} archivo(s) sin commit en plus-web: el servidor de desarrollo los sirve igual.`);

      if (options.remote !== false && info.branch !== "HEAD") {
        try {
          const line = git(dir, ["ls-remote", "origin", `refs/heads/${info.branch}`], 20_000);
          const remoteSha = line.split(/\s+/)[0];
          if (!remoteSha) {
            info.remote = "desconocido";
            info.notes.push(`La rama ${info.branch} no existe en el remoto (solo local).`);
          } else {
            info.remoteCommit = remoteSha.slice(0, 8);
            const localSha = git(dir, ["rev-parse", "HEAD"]);
            if (remoteSha === localSha) info.remote = "al-dia";
            else {
              try {
                // Si el commit remoto ya está en el repo local, se puede contar la distancia sin traer nada
                const [ahead, behind] = git(dir, ["rev-list", "--left-right", "--count", `HEAD...${remoteSha}`]).split(/\s+/).map(Number);
                info.ahead = ahead;
                info.behind = behind;
                info.remote = ahead && behind ? "divergido" : behind ? "atrasado" : "adelantado";
              } catch {
                info.remote = "atrasado";
                info.notes.push(`El remoto tiene commits que este repo local aún no conoce (${info.remoteCommit}).`);
              }
              if (info.remote === "atrasado") info.notes.push(`plus-web está atrasado respecto de origin/${info.branch}: falta un pull (lo hace el usuario).`);
              if (info.remote === "adelantado") info.notes.push(`plus-web tiene ${info.ahead} commit(s) locales que no están en origin/${info.branch}.`);
              if (info.remote === "divergido") info.notes.push(`plus-web y origin/${info.branch} divergieron (${info.ahead} locales, ${info.behind} del remoto).`);
            }
          }
        } catch {
          info.remote = "desconocido";
          info.notes.push("No se pudo consultar el remoto (sin red o sin acceso): se muestra solo el estado local.");
        }
      }
    } catch {
      info.notes.push(`${dir} no es un repositorio git.`);
    }
  }

  // Prueba definitiva: lo que el servidor entrega ahora
  for (const spec of options.serves ?? []) {
    const at = spec.indexOf(":");
    const file = at > 0 ? spec.slice(0, at) : spec;
    const text = at > 0 ? spec.slice(at + 1) : "";
    try {
      const res = await fetch(new URL(file.replace(/^\//, ""), url), { signal: AbortSignal.timeout(20_000) });
      const body = res.ok ? await res.text() : "";
      const found = text ? body.split(text).length - 1 : body.length ? 1 : 0;
      (info.serves ??= []).push({ file, text, found });
      if (!res.ok) info.notes.push(`El servidor respondió ${res.status} para ${file}.`);
    } catch (error) {
      (info.serves ??= []).push({ file, text, found: 0 });
      info.notes.push(`No se pudo pedir ${file}: ${error instanceof Error ? error.message : String(error)}.`);
    }
  }
  return info;
}

const REMOTE_LABEL: Record<RemoteState, string> = {
  "al-dia": "al día con el remoto",
  atrasado: "ATRASADO respecto del remoto",
  adelantado: "con commits locales sin subir",
  divergido: "DIVERGIDO del remoto",
  desconocido: "remoto no consultado",
};

/** Una línea: `main@49cbbaba · al día con el remoto · 1 archivo(s) sin commit`. */
export function describeFront(info: FrontInfo): string {
  if (!info.reachable) return `${info.url} no responde`;
  if (!info.branch) return `${info.url} responde (rama y commit sin determinar)`;
  const parts = [`${info.branch}@${info.commit}`];
  if (info.remote) parts.push(REMOTE_LABEL[info.remote]);
  if (info.dirty) parts.push(`${info.dirty} archivo(s) sin commit`);
  return parts.join(" · ");
}

/** Texto corto que queda en el reporte de la corrida (variable `FRONT_VERSION`). */
export function frontVersion(info: FrontInfo): string {
  if (!info.branch) return info.reachable ? "sin determinar" : "no responde";
  return `${info.branch}@${info.commit}${info.dirty ? "+cambios locales" : ""}${info.remote && info.remote !== "al-dia" && info.remote !== "desconocido" ? ` (${info.remote})` : ""}`;
}

/** ¿Coincide con lo esperado? `expect` es una rama o el comienzo de un commit. */
export function matchesExpectation(info: FrontInfo, expected: string): boolean {
  return !!info.branch && (info.branch === expected || (info.commit !== undefined && (info.commit.startsWith(expected) || expected.startsWith(info.commit))));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const valueOf = (flag: string): string[] => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : a.startsWith(`${flag}=`) ? [a.slice(flag.length + 1)] : []));
  const expected = valueOf("--expect")[0];
  const info = await readFront({ remote: !args.includes("--offline"), serves: valueOf("--serves") });

  console.log(`plus-web en ${info.url}: ${describeFront(info)}`);
  if (info.dir) console.log(`  repo:    ${info.dir}`);
  if (info.subject) console.log(`  último:  ${info.commit} · ${info.date} · ${info.subject}`);
  if (info.remoteCommit && info.remote !== "al-dia") console.log(`  remoto:  ${info.remoteCommit} (origin/${info.branch})`);
  for (const s of info.serves ?? []) console.log(`  sirve:   ${s.file}${s.text ? ` contiene «${s.text}»: ${s.found ? `sí (${s.found})` : "NO"}` : ` ${s.found ? "responde" : "no responde"}`}`);
  for (const note of info.notes) console.log(`  aviso:   ${note}`);

  let failed = !info.reachable;
  if (expected) {
    const ok = matchesExpectation(info, expected);
    console.log(`  esperado: ${expected} → ${ok ? "coincide" : "NO COINCIDE (la rama o el commit servidos son otros; cámbialo antes de ejecutar)"}`);
    failed ||= !ok;
  }
  if ((info.serves ?? []).some((s) => s.text && !s.found)) failed = true;
  process.exit(failed ? 1 : 0);
}

if (require.main === module) void main();
