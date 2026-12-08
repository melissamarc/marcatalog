import { useEffect, useState } from "react";

/** Devolve o valor só depois que ele parar de mudar por `atraso` ms. */
export function useDebounce(valor, atraso = 250) {
  const [valorAtrasado, setValorAtrasado] = useState(valor);

  useEffect(() => {
    const temporizador = setTimeout(
      () => setValorAtrasado(valor),
      atraso
    );

    return () => clearTimeout(temporizador);
  }, [valor, atraso]);

  return valorAtrasado;
}
