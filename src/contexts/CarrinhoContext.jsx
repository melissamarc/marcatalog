import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

import { calcularPreco } from "../utils/precos";
import { urlMiniatura } from "../utils/imagens";

const CarrinhoContext = createContext();

const CHAVE_CARRINHO = "marcatalog-carrinho";

function carregarCarrinhoSalvo() {
  try {
    const carrinhoSalvo = localStorage.getItem(
      CHAVE_CARRINHO
    );

    if (!carrinhoSalvo) {
      return {
        catalogoSlug: null,
        itens: [],
      };
    }

    return JSON.parse(carrinhoSalvo);
  } catch {
    return {
      catalogoSlug: null,
      itens: [],
    };
  }
}

export function CarrinhoProvider({ children }) {
  const [carrinho, setCarrinho] = useState(
    carregarCarrinhoSalvo
  );

  useEffect(() => {
    localStorage.setItem(
      CHAVE_CARRINHO,
      JSON.stringify(carrinho)
    );
  }, [carrinho]);

  function adicionarProduto(
    produto,
    catalogoSlug,
    variacao = null
  ) {
    setCarrinho((carrinhoAtual) => {
      const itensAtuais =
        carrinhoAtual.catalogoSlug === catalogoSlug
          ? carrinhoAtual.itens
          : [];

      const chaveCarrinho = variacao
        ? `${produto.id}-${variacao.id}`
        : produto.id;

      const produtoExistente = itensAtuais.find(
        (item) =>
          item.chaveCarrinho === chaveCarrinho
      );

      if (produtoExistente) {
        return {
          catalogoSlug,
          itens: itensAtuais.map((item) =>
            item.chaveCarrinho === chaveCarrinho
              ? {
                  ...item,
                  quantidade:
                    item.quantidade + 1,
                }
              : item
          ),
        };
      }

      const { precoFinal, precoOriginal, emPromocao } =
        calcularPreco(produto, variacao);

      const imagemFinal =
        variacao?.imagem_url ||
        produto.imagem_url ||
        null;

      return {
        catalogoSlug,
        itens: [
          ...itensAtuais,
          {
            // Só o que o carrinho, o PDF e o pedido usam. Antes o produto
            // inteiro (com descrição e todas as variações) era gravado no
            // localStorage a cada alteração do carrinho.
            id: produto.id,
            nome: produto.nome,
            chaveCarrinho,
            preco: precoFinal,
            precoOriginal: emPromocao
              ? precoOriginal
              : null,
            // miniatura: o carrinho e o PDF mostram a foto pequena
            imagem_url: urlMiniatura(imagemFinal),
            variacaoSelecionada: variacao
              ? {
                  id: variacao.id,
                  nome: variacao.nome,
                  tipo: variacao.tipo,
                }
              : null,
            quantidade: 1,
          },
        ],
      };
    });
  }

  function alterarQuantidade(
    chaveCarrinho,
    quantidade
  ) {
    if (quantidade <= 0) {
      removerProduto(chaveCarrinho);
      return;
    }

    setCarrinho((carrinhoAtual) => ({
      ...carrinhoAtual,
      itens: carrinhoAtual.itens.map((item) =>
        item.chaveCarrinho === chaveCarrinho
          ? {
              ...item,
              quantidade,
            }
          : item
      ),
    }));
  }

  function removerProduto(chaveCarrinho) {
    setCarrinho((carrinhoAtual) => ({
      ...carrinhoAtual,
      itens: carrinhoAtual.itens.filter(
        (item) =>
          item.chaveCarrinho !== chaveCarrinho
      ),
    }));
  }

  function limparCarrinho() {
    setCarrinho({
      catalogoSlug: null,
      itens: [],
    });
  }

  const quantidadeTotal = carrinho.itens.reduce(
    (total, item) =>
      total + item.quantidade,
    0
  );

  const valorTotal = carrinho.itens.reduce(
    (total, item) =>
      total +
      Number(item.preco) * item.quantidade,
    0
  );

  return (
    <CarrinhoContext.Provider
      value={{
        carrinho,
        adicionarProduto,
        alterarQuantidade,
        removerProduto,
        limparCarrinho,
        quantidadeTotal,
        valorTotal,
      }}
    >
      {children}
    </CarrinhoContext.Provider>
  );
}

export function useCarrinho() {
  return useContext(CarrinhoContext);
}