import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useParams } from "react-router-dom";
import {
  PackageSearch,
  Search,
  SlidersHorizontal,
  Star,
  Store,
  X,
} from "lucide-react";
import { supabase } from "../services/supabase";
import {
  jaRegistrouVisita,
  registrarEvento,
} from "../services/eventos";
import {
  calcularPreco,
  formatarPreco,
} from "../utils/precos";
import Carrinho from "../components/Carrinho";
import ProdutoCatalogo from "../components/ProdutoCatalogo";
import ModalProduto from "../components/ModalProduto";
import ImagemOtimizada from "../components/ImagemOtimizada";
import { useDebounce } from "../utils/useDebounce";
import "./Catalogo.css";
import "./CatalogoExtras.css";

const CATEGORIA_DESTAQUES = "__destaques__";

// Quantos produtos são desenhados por vez. Os demais entram conforme a
// pessoa rola a página, então as fotos só são baixadas quando necessárias.
const TAMANHO_LOTE = 24;

// Só o que a empresa precisa para o catálogo público. Antes era select("*"),
// o que também enviava o usuario_id do dono para qualquer visitante.
const COLUNAS_EMPRESA =
  "id, nome, slug, logo_url, whatsapp, tema_catalogo, cor_catalogo, recursos_novos, ativo";

const COLUNAS_VARIACAO =
  "id, tipo, nome, valor_adicional, imagem_url, ativo";

// Sem o modal de detalhes (recursos_novos) só estas colunas são usadas.
// Com o modal, o select("*") continua, porque ele mostra campos opcionais
// (sku, peso, material...) que podem existir na tabela de cada cliente.
const COLUNAS_PRODUTO =
  "id, empresa_id, nome, descricao, preco, preco_promocional, categoria, marca, imagem_url, selo, esgotado, ativo, criado_em";

// Cache em memória: voltar ao catálogo (ex.: indo ao painel e voltando)
// reaproveita os dados por alguns minutos em vez de refazer as 3 consultas.
const VALIDADE_CACHE_MS = 3 * 60 * 1000;
const cacheCatalogo = new Map();

function lerCache(slug) {
  const guardado = cacheCatalogo.get(slug);

  if (!guardado) {
    return null;
  }

  if (Date.now() - guardado.quando > VALIDADE_CACHE_MS) {
    cacheCatalogo.delete(slug);
    return null;
  }

  return guardado.dados;
}

function Catalogo() {
  const { slug } = useParams();

  const dadosEmCache = lerCache(slug);

  const [empresa, setEmpresa] = useState(
    dadosEmCache?.empresa ?? null
  );
  const [produtos, setProdutos] = useState(
    dadosEmCache?.produtos ?? []
  );
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [marca, setMarca] = useState("");
  const [ordenacao, setOrdenacao] = useState("recentes");
  const [painelAberto, setPainelAberto] = useState(false);
  const [precoMax, setPrecoMax] = useState(null);
  const [apenasDisponiveis, setApenasDisponiveis] =
    useState(false);
  const [carregando, setCarregando] = useState(!dadosEmCache);
  const [erro, setErro] = useState("");
  const [detalhe, setDetalhe] = useState(null);
  const [vendedores, setVendedores] = useState(
    dadosEmCache?.vendedores ?? []
  );
  const [lote, setLote] = useState({ chave: "", limite: TAMANHO_LOTE });

  // A busca só filtra a lista depois que a pessoa para de digitar.
  const buscaAplicada = useDebounce(busca, 250);

  useEffect(() => {
    // Ignora respostas de uma requisição antiga (ex.: troca rápida de slug)
    let cancelado = false;

    const emCache = lerCache(slug);

    if (emCache) {
      // Se o slug mudou com a página aberta, garante que o estado
      // acompanha os dados em cache desse catálogo.
      setEmpresa(emCache.empresa);
      setProdutos(emCache.produtos);
      setVendedores(emCache.vendedores);
      setErro("");
      setCarregando(false);
      return undefined;
    }

    async function carregarCatalogo() {
      setCarregando(true);
      setErro("");

      const { data: dadosEmpresa, error: erroEmpresa } =
        await supabase
          .from("empresas")
          .select(COLUNAS_EMPRESA)
          .eq("slug", slug)
          .eq("ativo", true)
          .single();

      if (cancelado) {
        return;
      }

      if (erroEmpresa || !dadosEmpresa) {
        setErro("Catálogo não encontrado.");
        setCarregando(false);
        return;
      }

      const colunasProduto = dadosEmpresa.recursos_novos
        ? "*"
        : COLUNAS_PRODUTO;

      // Produtos (com variações) e vendedores não dependem um do outro:
      // são buscados ao mesmo tempo.
      const [respostaProdutos, respostaVendedores] =
        await Promise.all([
          supabase
            .from("produtos")
            .select(
              `${colunasProduto}, variacoes_produto(${COLUNAS_VARIACAO})`
            )
            .eq("empresa_id", dadosEmpresa.id)
            .eq("ativo", true)
            .order("criado_em", { ascending: false }),
          supabase
            .from("vendedores")
            .select("id, nome, whatsapp")
            .eq("empresa_id", dadosEmpresa.id)
            .eq("ativo", true)
            .order("nome", { ascending: true }),
        ]);

      if (cancelado) {
        return;
      }

      if (respostaProdutos.error) {
        setErro("Não foi possível carregar os produtos.");
        setCarregando(false);
        return;
      }

      if (respostaVendedores.error) {
        setErro("Não foi possível carregar os vendedores.");
        setCarregando(false);
        return;
      }

      if (!jaRegistrouVisita(dadosEmpresa.id)) {
        registrarEvento(dadosEmpresa.id, "visita");
      }

      const dados = {
        empresa: dadosEmpresa,
        produtos: respostaProdutos.data ?? [],
        vendedores: respostaVendedores.data ?? [],
      };

      cacheCatalogo.set(slug, { quando: Date.now(), dados });

      setEmpresa(dados.empresa);
      setProdutos(dados.produtos);
      setVendedores(dados.vendedores);
      setCarregando(false);
    }

    carregarCatalogo();

    return () => {
      cancelado = true;
    };
  }, [slug]);

  const categorias = useMemo(() => {
    return [
      ...new Set(
        produtos
          .map((produto) => produto.categoria)
          .filter(Boolean)
      ),
    ].sort((categoriaA, categoriaB) =>
      categoriaA.localeCompare(categoriaB, "pt-BR")
    );
  }, [produtos]);

  const marcas = useMemo(() => {
    return [
      ...new Set(
        produtos
          .map((produto) => produto.marca)
          .filter(Boolean)
      ),
    ].sort((marcaA, marcaB) =>
      marcaA.localeCompare(marcaB, "pt-BR")
    );
  }, [produtos]);

  const possuiDestaques = useMemo(
    () =>
      produtos.some(
        (produto) => produto.selo === "destaque"
      ),
    [produtos]
  );

  const precoTeto = useMemo(() => {
    const maior = produtos.reduce(
      (maximo, produto) =>
        Math.max(
          maximo,
          calcularPreco(produto).precoFinal
        ),
      0
    );

    return Math.ceil(maior);
  }, [produtos]);

  const limitePreco =
    precoMax === null ? precoTeto : precoMax;

  const produtosFiltrados = useMemo(() => {
    const buscaNormalizada = buscaAplicada
      .toLocaleLowerCase("pt-BR")
      .trim();

    const produtosEncontrados = produtos.filter(
      (produto) => {
        const nome = produto.nome
          ?.toLocaleLowerCase("pt-BR") ?? "";

        const descricao = produto.descricao
          ?.toLocaleLowerCase("pt-BR") ?? "";

        const correspondeBusca =
          !buscaNormalizada ||
          nome.includes(buscaNormalizada) ||
          descricao.includes(buscaNormalizada);

        const correspondeCategoria =
          !categoria ||
          (categoria === CATEGORIA_DESTAQUES
            ? produto.selo === "destaque"
            : produto.categoria === categoria);

        const correspondeMarca =
          !marca || produto.marca === marca;

        const correspondePreco =
          precoMax === null ||
          calcularPreco(produto).precoFinal <=
            precoMax;

        const correspondeDisponibilidade =
          !apenasDisponiveis || !produto.esgotado;

        return (
          correspondeBusca &&
          correspondeCategoria &&
          correspondeMarca &&
          correspondePreco &&
          correspondeDisponibilidade
        );
      }
    );

    return [...produtosEncontrados].sort(
      (produtoA, produtoB) => {
        if (ordenacao === "antigos") {
          return (
            new Date(produtoA.criado_em).getTime() -
            new Date(produtoB.criado_em).getTime()
          );
        }

        if (ordenacao === "menor-preco") {
          return (
            calcularPreco(produtoA).precoFinal -
            calcularPreco(produtoB).precoFinal
          );
        }

        if (ordenacao === "maior-preco") {
          return (
            calcularPreco(produtoB).precoFinal -
            calcularPreco(produtoA).precoFinal
          );
        }

        if (ordenacao === "nome") {
          return (produtoA.nome ?? "").localeCompare(
            produtoB.nome ?? "",
            "pt-BR"
          );
        }

        return (
          new Date(produtoB.criado_em).getTime() -
          new Date(produtoA.criado_em).getTime()
        );
      }
    );
  }, [
    produtos,
    buscaAplicada,
    categoria,
    marca,
    precoMax,
    apenasDisponiveis,
    ordenacao,
  ]);

  // Métrica: busca que não encontrou nenhum produto
  useEffect(() => {
    const termo = buscaAplicada.trim();

    if (
      !empresa ||
      termo.length < 3 ||
      produtosFiltrados.length > 0
    ) {
      return undefined;
    }

    const temporizador = setTimeout(() => {
      registrarEvento(empresa.id, "busca_sem_resultado", {
        termo,
      });
    }, 1500);

    return () => clearTimeout(temporizador);
  }, [buscaAplicada, empresa, produtosFiltrados.length]);

  // Fecha o painel de filtros com a tecla Esc
  useEffect(() => {
    if (!painelAberto) {
      return undefined;
    }

    function aoPressionar(evento) {
      if (evento.key === "Escape") {
        setPainelAberto(false);
      }
    }

    window.addEventListener("keydown", aoPressionar);

    return () =>
      window.removeEventListener("keydown", aoPressionar);
  }, [painelAberto]);

  // Renderização progressiva: cada mudança de filtro volta ao 1º lote.
  const chaveFiltros = [
    buscaAplicada,
    categoria,
    marca,
    ordenacao,
    precoMax,
    apenasDisponiveis,
  ].join("|");

  const limiteVisivel =
    lote.chave === chaveFiltros ? lote.limite : TAMANHO_LOTE;

  const produtosVisiveis = useMemo(
    () => produtosFiltrados.slice(0, limiteVisivel),
    [produtosFiltrados, limiteVisivel]
  );

  const temMaisProdutos =
    produtosVisiveis.length < produtosFiltrados.length;

  const mostrarMais = useCallback(() => {
    setLote({
      chave: chaveFiltros,
      limite: limiteVisivel + TAMANHO_LOTE,
    });
  }, [chaveFiltros, limiteVisivel]);

  const sentinelaRef = useRef(null);

  // Carrega o próximo lote quando o fim da lista se aproxima da tela.
  useEffect(() => {
    const alvo = sentinelaRef.current;

    if (!temMaisProdutos || !alvo) {
      return undefined;
    }

    if (typeof IntersectionObserver === "undefined") {
      mostrarMais();
      return undefined;
    }

    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((entrada) => entrada.isIntersecting)) {
          mostrarMais();
        }
      },
      { rootMargin: "600px 0px" }
    );

    observador.observe(alvo);

    return () => observador.disconnect();
  }, [temMaisProdutos, mostrarMais]);

  // Função estável: não invalida o memo dos cards a cada render.
  const abrirDetalhe = useCallback(
    (produtoClicado, variacaoId) =>
      setDetalhe({
        produtoId: produtoClicado.id,
        variacaoId,
      }),
    []
  );

  function limparFiltros() {
    setBusca("");
    setCategoria("");
    setMarca("");
    setOrdenacao("recentes");
    setPrecoMax(null);
    setApenasDisponiveis(false);
  }

  if (carregando) {
    return (
      <main className="catalogo-carregando">
        <div />

        <p>Carregando catálogo...</p>
      </main>
    );
  }

  if (erro || !empresa) {
    return (
      <main className="catalogo-nao-encontrado">
        <Store size={40} />

        <h1>Marcatalog</h1>

        <p>{erro || "Catálogo não encontrado."}</p>
      </main>
    );
  }

  const produtoAberto = detalhe
    ? produtos.find(
        (produto) => produto.id === detalhe.produtoId
      )
    : null;

  const filtrosNoPainel =
    (marca ? 1 : 0) +
    (precoMax !== null && precoMax < precoTeto ? 1 : 0) +
    (apenasDisponiveis ? 1 : 0) +
    (ordenacao !== "recentes" ? 1 : 0);

  return (
    <main
      className={`catalogo-pagina catalogo-tema-${
        empresa.tema_catalogo ?? "claro"
      } catalogo-cor-${
        empresa.cor_catalogo ?? "cereja"
      }`}
    >
      <header className="catalogo-header">
        <div className="catalogo-header-conteudo">
          <div className="catalogo-empresa">
            {empresa.logo_url ? (
              <div className="catalogo-logo">
                <ImagemOtimizada
                  src={empresa.logo_url}
                  prioridade
                  alt={`Logotipo da ${empresa.nome}`}
                />
              </div>
            ) : (
              <div className="catalogo-logo catalogo-logo-padrao">
                <Store size={26} />
              </div>
            )}

            <div>
              <small>Catálogo digital</small>

              <h1>{empresa.nome}</h1>
            </div>
          </div>

         <Carrinho
  empresa={empresa}
  vendedores={vendedores}
/>
        </div>
      </header>

      <section className="catalogo-filtros-container">
        <div className="catalogo-busca">
          <Search size={20} />

          <input
            type="search"
            value={busca}
            onChange={(evento) =>
              setBusca(evento.target.value)
            }
            placeholder="O que você está procurando?"
            aria-label="Pesquisar produtos"
          />
        </div>

        <div className="catalogo-filtros">
          <button
            className="catalogo-botao-filtros"
            type="button"
            onClick={() => setPainelAberto(true)}
          >
            <SlidersHorizontal size={18} />
            Filtros
            {filtrosNoPainel > 0 && (
              <strong>{filtrosNoPainel}</strong>
            )}
          </button>
        </div>
      </section>

      <nav
        className="catalogo-categorias"
        aria-label="Categorias"
      >
        <button
          className={!categoria ? "ativa" : ""}
          type="button"
          onClick={() => setCategoria("")}
        >
          Todos
        </button>

        {possuiDestaques && (
          <button
            className={
              categoria === CATEGORIA_DESTAQUES
                ? "ativa"
                : ""
            }
            type="button"
            onClick={() =>
              setCategoria(CATEGORIA_DESTAQUES)
            }
          >
            <Star size={14} />
            Destaques
          </button>
        )}

        {categorias.map((nomeCategoria) => (
          <button
            className={
              categoria === nomeCategoria ? "ativa" : ""
            }
            key={nomeCategoria}
            type="button"
            onClick={() => setCategoria(nomeCategoria)}
          >
            {nomeCategoria}
          </button>
        ))}
      </nav>

      <div
        className={
          painelAberto
            ? "catalogo-painel-fundo aberto"
            : "catalogo-painel-fundo"
        }
        onClick={() => setPainelAberto(false)}
      />

      <aside
        className={
          painelAberto
            ? "catalogo-painel-filtros aberto"
            : "catalogo-painel-filtros"
        }
        aria-label="Filtros"
        aria-hidden={!painelAberto}
      >
        <header>
          <h2>Filtros</h2>

          <button
            type="button"
            onClick={() => setPainelAberto(false)}
            aria-label="Fechar filtros"
          >
            <X size={20} />
          </button>
        </header>

        <div className="catalogo-painel-corpo">
          <div className="catalogo-painel-grupo">
            <label htmlFor="filtro-ordenacao">
              Ordenar por
            </label>

            <select
              id="filtro-ordenacao"
              value={ordenacao}
              onChange={(evento) =>
                setOrdenacao(evento.target.value)
              }
            >
              <option value="recentes">
                Mais recentes
              </option>
              <option value="antigos">
                Mais antigos
              </option>
              <option value="menor-preco">
                Menor preço
              </option>
              <option value="maior-preco">
                Maior preço
              </option>
              <option value="nome">Nome de A a Z</option>
            </select>
          </div>

          {marcas.length > 0 && (
            <div className="catalogo-painel-grupo">
              <label htmlFor="filtro-marca">Marca</label>

              <select
                id="filtro-marca"
                value={marca}
                onChange={(evento) =>
                  setMarca(evento.target.value)
                }
              >
                <option value="">Todas as marcas</option>

                {marcas.map((nomeMarca) => (
                  <option
                    key={nomeMarca}
                    value={nomeMarca}
                  >
                    {nomeMarca}
                  </option>
                ))}
              </select>
            </div>
          )}

          {precoTeto > 0 && (
            <div className="catalogo-painel-grupo">
              <label htmlFor="filtro-preco">
                Preço até{" "}
                <strong>
                  {precoMax === null ||
                  precoMax >= precoTeto
                    ? "sem limite"
                    : formatarPreco(limitePreco)}
                </strong>
              </label>

              <input
                id="filtro-preco"
                type="range"
                min="0"
                max={precoTeto}
                step={precoTeto > 200 ? 5 : 1}
                value={limitePreco}
                onChange={(evento) => {
                  const valor = Number(
                    evento.target.value
                  );

                  setPrecoMax(
                    valor >= precoTeto ? null : valor
                  );
                }}
              />
            </div>
          )}

          <label className="catalogo-painel-check">
            <input
              type="checkbox"
              checked={apenasDisponiveis}
              onChange={(evento) =>
                setApenasDisponiveis(
                  evento.target.checked
                )
              }
            />
            Mostrar só produtos disponíveis
          </label>
        </div>

        <footer>
          <button
            className="secundario"
            type="button"
            onClick={limparFiltros}
          >
            Limpar filtros
          </button>

          <button
            type="button"
            onClick={() => setPainelAberto(false)}
          >
            Ver {produtosFiltrados.length}{" "}
            {produtosFiltrados.length === 1
              ? "produto"
              : "produtos"}
          </button>
        </footer>
      </aside>

      <section className="catalogo-produtos-secao">
        <div className="catalogo-produtos-topo">
          <div>
            <p>Nossa seleção</p>

            <h2>Produtos</h2>
          </div>

          <span>
            {produtosFiltrados.length}{" "}
            {produtosFiltrados.length === 1
              ? "produto"
              : "produtos"}
          </span>
        </div>

        {produtosFiltrados.length === 0 ? (
          <div className="catalogo-vazio">
            <span>
              <PackageSearch size={34} />
            </span>

            <h3>Nenhum produto encontrado</h3>

            <p>
              Tente pesquisar outro nome ou remova os filtros.
            </p>

            <button
              type="button"
              onClick={limparFiltros}
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div className="catalogo-produtos-grid">
            {produtosVisiveis.map((produto) => (
              <ProdutoCatalogo
                key={produto.id}
                produto={produto}
                empresa={empresa}
                onAbrir={
                  empresa.recursos_novos
                    ? abrirDetalhe
                    : undefined
                }
              />
            ))}
          </div>
        )}

        {temMaisProdutos && (
          <div
            className="catalogo-ver-mais"
            ref={sentinelaRef}
          >
            <button type="button" onClick={mostrarMais}>
              Ver mais produtos
            </button>
          </div>
        )}
      </section>

      <footer className="catalogo-footer">
        <div>
          {empresa.logo_url ? (
            <ImagemOtimizada
              src={empresa.logo_url}
              alt={`Logotipo da ${empresa.nome}`}
            />
          ) : (
            <Store size={22} />
          )}

          <strong>{empresa.nome}</strong>
        </div>

        <p>
          Catálogo criado com <span>Marcatalog</span>
        </p>
      </footer>

      {empresa.recursos_novos && produtoAberto && (
        <ModalProduto
          key={produtoAberto.id}
          produto={produtoAberto}
          empresa={empresa}
          variacaoInicialId={detalhe.variacaoId}
          aoFechar={() => setDetalhe(null)}
        />
      )}
    </main>
  );
}

export default Catalogo;