import { supabase } from "../services/supabase";

/**
 * Otimização e envio de imagens para o Supabase Storage.
 *
 * Por que isto existe: antes, a foto original (muitas vezes vários MB) era
 * enviada sem compressão e sem cacheControl, e era essa mesma foto que
 * aparecia em cada card das listagens. Agora cada foto de produto gera:
 *   - versão principal  "<uuid>-p.<ext>" (máx. 1600 px, WebP) -> modal/zoom
 *   - miniatura         "<uuid>-m.webp"  (máx.  480 px, WebP) -> listagens
 * Os nomes são únicos (UUID), então o conteúdo nunca muda e o cache pode
 * durar 1 ano ("immutable"), tanto no navegador quanto no CDN.
 *
 * Imagens antigas (sem o sufixo "-p") continuam funcionando: nelas a
 * "miniatura" é a própria URL original. Nenhuma migração é obrigatória.
 */

const LIMITE_PRINCIPAL = 1600;
const LIMITE_MINIATURA = 480;
const LIMITE_LOGO = 512;
const QUALIDADE_PRINCIPAL = 0.82;
const QUALIDADE_MINIATURA = 0.75;

// Nomes únicos => conteúdo imutável => cache longo é seguro.
export const CACHE_CONTROL_IMUTAVEL = "31536000";

const PADRAO_PRINCIPAL = /-p\.(?:webp|jpe?g|png)(\?.*)?$/i;

const EXTENSAO_POR_TIPO = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Dada a URL da foto principal, devolve a URL da miniatura (se existir). */
export function urlMiniatura(url) {
  if (typeof url !== "string" || !PADRAO_PRINCIPAL.test(url)) {
    return url;
  }

  return url.replace(PADRAO_PRINCIPAL, "-m.webp$1");
}

/** Extrai o caminho do arquivo dentro do bucket a partir da URL pública. */
export function caminhoDaUrl(url, bucket) {
  if (!url) {
    return null;
  }

  const partes = url.split(`/storage/v1/object/public/${bucket}/`);

  if (partes.length !== 2) {
    return null;
  }

  return decodeURIComponent(partes[1].split("?")[0]);
}

/** Remove a imagem (e a miniatura, se houver) do Storage. Nunca lança erro. */
export async function removerImagem(bucket, url) {
  const principal = caminhoDaUrl(url, bucket);

  if (!principal) {
    return;
  }

  const caminhos = [principal];

  if (PADRAO_PRINCIPAL.test(principal)) {
    caminhos.push(principal.replace(PADRAO_PRINCIPAL, "-m.webp"));
  }

  try {
    await supabase.storage.from(bucket).remove(caminhos);
  } catch {
    // limpeza é "melhor esforço": não atrapalha o fluxo do usuário
  }
}

async function carregarBitmap(arquivo) {
  try {
    return await createImageBitmap(arquivo, {
      imageOrientation: "from-image",
    });
  } catch {
    // Navegadores sem essa opção: usa <img>, que já respeita o EXIF.
    return new Promise((resolver, rejeitar) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();

      img.onload = () => {
        URL.revokeObjectURL(url);
        resolver(img);
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        rejeitar(new Error("Não foi possível ler a imagem."));
      };

      img.src = url;
    });
  }
}

function dimensoes(fonte) {
  return {
    largura: fonte.naturalWidth || fonte.width,
    altura: fonte.naturalHeight || fonte.height,
  };
}

function desenharEmBlob(fonte, limite, tipo, qualidade) {
  const { largura, altura } = dimensoes(fonte);
  const escala = Math.min(1, limite / Math.max(largura, altura));

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(largura * escala));
  canvas.height = Math.max(1, Math.round(altura * escala));

  const contexto = canvas.getContext("2d");
  contexto.imageSmoothingQuality = "high";
  contexto.drawImage(fonte, 0, 0, canvas.width, canvas.height);

  return new Promise((resolver) => {
    canvas.toBlob(resolver, tipo, qualidade);
  });
}

async function eWebpAnimado(arquivo) {
  if (arquivo.type !== "image/webp") {
    return false;
  }

  const inicio = new Uint8Array(await arquivo.slice(0, 4096).arrayBuffer());
  const texto = String.fromCharCode(...inicio);

  return texto.includes("ANIM");
}

/**
 * Gera a versão principal e a miniatura de uma foto de produto.
 * Devolve null quando é melhor enviar o arquivo original sem alterações
 * (navegador sem suporte a WebP, WebP animado, erro de leitura...).
 */
async function otimizarProduto(arquivo) {
  try {
    if (await eWebpAnimado(arquivo)) {
      return null;
    }

    const fonte = await carregarBitmap(arquivo);
    const { largura, altura } = dimensoes(fonte);
    const jaPequena = Math.max(largura, altura) <= LIMITE_PRINCIPAL;

    const [principalWebp, miniatura] = await Promise.all([
      desenharEmBlob(
        fonte,
        LIMITE_PRINCIPAL,
        "image/webp",
        QUALIDADE_PRINCIPAL
      ),
      desenharEmBlob(
        fonte,
        LIMITE_MINIATURA,
        "image/webp",
        QUALIDADE_MINIATURA
      ),
    ]);

    fonte.close?.();

    // Se o navegador não sabe gerar WebP, o canvas devolve PNG: desiste.
    if (
      !principalWebp ||
      !miniatura ||
      principalWebp.type !== "image/webp" ||
      miniatura.type !== "image/webp"
    ) {
      return null;
    }

    // Foto já leve e pequena: mantém o arquivo original como principal.
    const manterOriginal =
      jaPequena &&
      arquivo.size <= principalWebp.size &&
      EXTENSAO_POR_TIPO[arquivo.type];

    return {
      principal: manterOriginal
        ? { blob: arquivo, tipo: arquivo.type }
        : { blob: principalWebp, tipo: "image/webp" },
      miniatura: { blob: miniatura, tipo: "image/webp" },
    };
  } catch {
    return null;
  }
}

async function enviarArquivo(bucket, caminho, blob, tipo) {
  return supabase.storage.from(bucket).upload(caminho, blob, {
    cacheControl: CACHE_CONTROL_IMUTAVEL,
    contentType: tipo,
    upsert: false,
  });
}

function extensaoDoArquivo(arquivo) {
  return (
    EXTENSAO_POR_TIPO[arquivo.type] ||
    arquivo.name.split(".").pop().toLowerCase()
  );
}

async function enviarOriginal(bucket, pasta, arquivo) {
  const caminho = `${pasta}/${crypto.randomUUID()}.${extensaoDoArquivo(
    arquivo
  )}`;

  const { error } = await enviarArquivo(
    bucket,
    caminho,
    arquivo,
    arquivo.type
  );

  if (error) {
    return { erro: error };
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(caminho);

  return { url: data.publicUrl };
}

/**
 * Envia uma foto de PRODUTO ou de VARIAÇÃO (bucket "produtos").
 * Retorna { url } em caso de sucesso ou { erro } (mesma mensagem do
 * Supabase que as telas já exibiam).
 */
export async function enviarFotoProduto(pasta, arquivo, bucket = "produtos") {
  const otimizado = await otimizarProduto(arquivo);

  if (!otimizado) {
    return enviarOriginal(bucket, pasta, arquivo);
  }

  const base = `${pasta}/${crypto.randomUUID()}`;
  const caminhoPrincipal = `${base}-p.${
    EXTENSAO_POR_TIPO[otimizado.principal.tipo]
  }`;
  const caminhoMiniatura = `${base}-m.webp`;

  const [principal, miniatura] = await Promise.all([
    enviarArquivo(
      bucket,
      caminhoPrincipal,
      otimizado.principal.blob,
      otimizado.principal.tipo
    ),
    enviarArquivo(
      bucket,
      caminhoMiniatura,
      otimizado.miniatura.blob,
      otimizado.miniatura.tipo
    ),
  ]);

  if (principal.error || miniatura.error) {
    // Sem as duas versões a convenção de nomes quebraria: desfaz e tenta
    // o envio simples do original.
    await supabase.storage
      .from(bucket)
      .remove([caminhoPrincipal, caminhoMiniatura])
      .catch(() => {});

    return enviarOriginal(bucket, pasta, arquivo);
  }

  const { data } = supabase.storage
    .from(bucket)
    .getPublicUrl(caminhoPrincipal);

  return { url: data.publicUrl };
}

/**
 * Envia o LOGOTIPO (bucket "logos"). Mantém o formato (PNG com
 * transparência, JPEG...) porque a logo também aparece nas prévias de
 * WhatsApp/Facebook (og:image). Só reduz se for maior que 512 px.
 */
export async function enviarLogo(pasta, arquivo) {
  try {
    const fonte = await carregarBitmap(arquivo);
    const { largura, altura } = dimensoes(fonte);

    if (
      Math.max(largura, altura) > LIMITE_LOGO &&
      EXTENSAO_POR_TIPO[arquivo.type]
    ) {
      const reduzida = await desenharEmBlob(
        fonte,
        LIMITE_LOGO,
        arquivo.type,
        0.9
      );

      fonte.close?.();

      if (
        reduzida &&
        reduzida.type === arquivo.type &&
        reduzida.size < arquivo.size
      ) {
        const caminho = `${pasta}/${crypto.randomUUID()}.${
          EXTENSAO_POR_TIPO[arquivo.type]
        }`;

        const { error } = await enviarArquivo(
          "logos",
          caminho,
          reduzida,
          arquivo.type
        );

        if (!error) {
          const { data } = supabase.storage
            .from("logos")
            .getPublicUrl(caminho);

          return { url: data.publicUrl };
        }
      }
    } else {
      fonte.close?.();
    }
  } catch {
    // cai no envio do original
  }

  return enviarOriginal("logos", pasta, arquivo);
}
