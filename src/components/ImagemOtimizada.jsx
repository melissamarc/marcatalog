import { useState } from "react";
import { urlMiniatura } from "../utils/imagens";

/**
 * <img> com carregamento sob demanda.
 *
 * - miniatura: usa a versão leve (480 px) quando ela existe; se por algum
 *   motivo falhar, volta sozinha para a foto original.
 * - loading="lazy": o navegador só baixa a foto quando ela está perto de
 *   aparecer na tela.
 * - prioridade: use nas imagens visíveis logo ao abrir a página.
 */
function ImagemOtimizada({
  src,
  miniatura = false,
  prioridade = false,
  ...resto
}) {
  const [srcComFalha, setSrcComFalha] = useState(null);

  const usarMiniatura = miniatura && srcComFalha !== src;
  const url = usarMiniatura ? urlMiniatura(src) : src;

  return (
    <img
      {...resto}
      src={url}
      loading={prioridade ? "eager" : "lazy"}
      decoding="async"
      onError={(evento) => {
        if (usarMiniatura && url !== src) {
          setSrcComFalha(src);
        }

        resto.onError?.(evento);
      }}
    />
  );
}

export default ImagemOtimizada;
