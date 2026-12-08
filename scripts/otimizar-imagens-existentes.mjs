#!/usr/bin/env node
/**
 * Otimiza as imagens de produtos/variações que JÁ estão no Storage.
 *
 * Sem isto, só as fotos enviadas daqui para frente nascem leves; as
 * antigas continuam sendo servidas no tamanho original.
 *
 * SEGURANÇA
 *  - Roda no SEU computador, NUNCA no navegador. Usa a service_role key
 *    apenas por variável de ambiente (não grave em arquivo do projeto).
 *  - Por padrão é simulação (dry-run): não envia nem altera nada.
 *  - Com --aplicar: ENVIA versões novas (nomes novos) e atualiza a coluna
 *    imagem_url. NUNCA apaga os originais. Um backup JSON "antigo -> novo"
 *    é salvo antes de cada atualização, permitindo desfazer.
 *  - Não altera buckets, políticas nem permissões.
 *
 * USO (na pasta do projeto)
 *   npm install --no-save sharp @supabase/supabase-js
 *   export SUPABASE_URL="https://SEU-PROJETO.supabase.co"
 *   export SUPABASE_SERVICE_ROLE_KEY="..."   # só no terminal
 *   node scripts/otimizar-imagens-existentes.mjs              # simulação
 *   node scripts/otimizar-imagens-existentes.mjs --aplicar --limite=50
 *
 * Opções: --aplicar  --limite=N (padrão 50 por execução)
 *         --minimo-kb=N (só imagens maiores que N KB; padrão 200)
 * Pode ser repetido: imagens já otimizadas (sufixo -p) são ignoradas.
 */
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";

const argumentos = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);

const aplicar = Boolean(argumentos.aplicar);
const limite = Number(argumentos.limite ?? 50);
const minimoBytes = Number(argumentos["minimo-kb"] ?? 200) * 1024;
const BUCKET = "produtos";
const CACHE = "31536000";

const url = process.env.SUPABASE_URL;
const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !chave) {
  console.error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const supabase = createClient(url, chave, {
  auth: { persistSession: false },
});

const MARCA = `/storage/v1/object/public/${BUCKET}/`;

function caminhoDaUrl(u) {
  const partes = (u ?? "").split(MARCA);
  return partes.length === 2 ? decodeURIComponent(partes[1]) : null;
}

async function gerar(buffer) {
  const base = sharp(buffer, { failOn: "none" }).rotate();
  const meta = await base.metadata();

  if (meta.pages && meta.pages > 1) return null; // animada: não mexe

  const principal = await base
    .clone()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const miniatura = await base
    .clone()
    .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();

  return { principal, miniatura };
}

async function processar(tabela, linha, pasta, relatorio) {
  const caminho = caminhoDaUrl(linha.imagem_url);

  if (!caminho || /-p\.(webp|jpe?g|png)$/i.test(caminho)) return false;

  const { data: arquivo, error } = await supabase.storage
    .from(BUCKET)
    .download(caminho);

  if (error) {
    console.warn(`  ! não baixou ${caminho}: ${error.message}`);
    return false;
  }

  const original = Buffer.from(await arquivo.arrayBuffer());

  if (original.length < minimoBytes) return false;

  const gerado = await gerar(original);
  if (!gerado) return false;

  const economia = original.length - gerado.principal.length;
  if (economia <= 0) return false;

  const base = `${pasta(caminho)}/${randomUUID()}`;
  const novoPrincipal = `${base}-p.webp`;
  const novaMiniatura = `${base}-m.webp`;

  console.log(
    `  ${tabela} ${linha.id}: ${(original.length / 1024).toFixed(0)} KB -> ` +
      `${(gerado.principal.length / 1024).toFixed(0)} KB (+ miniatura ` +
      `${(gerado.miniatura.length / 1024).toFixed(0)} KB)`
  );

  if (!aplicar) return { economia };

  const opcoes = { cacheControl: CACHE, contentType: "image/webp", upsert: false };

  const [a, b] = await Promise.all([
    supabase.storage.from(BUCKET).upload(novoPrincipal, gerado.principal, opcoes),
    supabase.storage.from(BUCKET).upload(novaMiniatura, gerado.miniatura, opcoes),
  ]);

  if (a.error || b.error) {
    console.warn(`  ! falha no envio: ${(a.error ?? b.error).message}`);
    await supabase.storage.from(BUCKET).remove([novoPrincipal, novaMiniatura]);
    return false;
  }

  const novaUrl = supabase.storage.from(BUCKET).getPublicUrl(novoPrincipal).data.publicUrl;

  relatorio.push({ tabela, id: linha.id, antiga: linha.imagem_url, nova: novaUrl });
  mkdirSync("backup-imagens", { recursive: true });
  writeFileSync("backup-imagens/relatorio.json", JSON.stringify(relatorio, null, 2));

  const { error: erroUpdate } = await supabase
    .from(tabela)
    .update({ imagem_url: novaUrl })
    .eq("id", linha.id)
    .eq("imagem_url", linha.imagem_url); // só se ninguém mudou nesse meio tempo

  if (erroUpdate) {
    console.warn(`  ! não atualizou o registro: ${erroUpdate.message}`);
    return false;
  }

  return { economia };
}

const relatorio = [];
let total = 0;
let economiaTotal = 0;

for (const [tabela, pasta] of [
  ["produtos", (c) => c.split("/").slice(0, -1).join("/")],
  ["variacoes_produto", (c) => c.split("/").slice(0, -1).join("/")],
]) {
  console.log(`\n${tabela}:`);

  const { data, error } = await supabase
    .from(tabela)
    .select("id, imagem_url")
    .not("imagem_url", "is", null);

  if (error) {
    console.error(error.message);
    continue;
  }

  for (const linha of data) {
    if (total >= limite) break;
    const resultado = await processar(tabela, linha, pasta, relatorio);
    if (resultado) {
      total += 1;
      economiaTotal += resultado.economia;
    }
  }
}

console.log(
  `\n${aplicar ? "Otimizadas" : "Seriam otimizadas"}: ${total} imagens, ` +
    `economia de ${(economiaTotal / 1024 / 1024).toFixed(1)} MB no tamanho servido.`
);
if (!aplicar) console.log("Simulação: nada foi enviado. Use --aplicar para executar.");
else console.log("Originais preservados. Backup em backup-imagens/relatorio.json.");
