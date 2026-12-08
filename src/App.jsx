import { Suspense, lazy } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { CarrinhoProvider } from "./contexts/CarrinhoContext";


import RotaAssinante from "./components/RotaAssinante";
import RotaProtegida from "./components/RotaProtegida";

const Home = lazy(() => import("./pages/Home"));
const Login = lazy(() => import("./pages/Login"));
const Admin = lazy(() => import("./pages/Admin"));
const AdminPlataforma = lazy(() => import("./pages/AdminPlataforma"));

const CriarEmpresa = lazy(() => import("./pages/CriarEmpresa"));
const AdicionarProduto = lazy(() => import("./pages/AdicionarProduto"));
const GerenciarProdutos = lazy(() => import("./pages/GerenciarProdutos"));
const EditarProduto = lazy(() => import("./pages/EditarProduto"));
const VariacoesProduto = lazy(() => import("./pages/VariacoesProduto"));
const ImportarProdutos = lazy(() => import("./pages/ImportarProdutos"));
const Metricas = lazy(() => import("./pages/Metricas"));
const PedidosCopia = lazy(() => import("./pages/PedidosCopia"));
const GerenciarVendedores = lazy(() => import("./pages/GerenciarVendedores"));

const ConfiguracoesEmpresa = lazy(() => import("./pages/ConfiguracoesEmpresa"));
// O catálogo público fica no pacote principal (é a página mais acessada e
// evita uma ida extra à rede). Todas as demais páginas são carregadas só
// quando a pessoa as abre (code splitting).
import Catalogo from "./pages/Catalogo";

const EsqueciSenha = lazy(() => import("./pages/EsqueciSenha"));
const RedefinirSenha = lazy(() => import("./pages/RedefinirSenha"));

function App() {
  return (
 
    <AuthProvider>
      <CarrinhoProvider>
        <BrowserRouter>
          <Suspense fallback={<p>Carregando...</p>}>
          <Routes>
            <Route path="/" element={<Home />} />

            <Route path="/login" element={<Login />} />

            <Route
              path="/esqueci-senha"
              element={<EsqueciSenha />}
            />

            <Route
              path="/redefinir-senha"
              element={<RedefinirSenha />}
            />

            <Route
              path="/catalogo/:slug"
              element={<Catalogo />}
            />

            <Route
              path="/admin"
              element={
                <RotaAssinante>
                  <Admin />
                </RotaAssinante>
              }
            />

            <Route
              path="/criar-empresa"
              element={
                <RotaAssinante>
                  <CriarEmpresa />
                </RotaAssinante>
              }
            />

<Route
  path="/admin/vendedores"
  element={
    <RotaAssinante>
      <GerenciarVendedores />
    </RotaAssinante>
  }
/>

            <Route
              path="/admin/produtos"
              element={
                <RotaAssinante>
                  <GerenciarProdutos />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/produtos/importar"
              element={
                <RotaAssinante>
                  <ImportarProdutos />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/metricas"
              element={
                <RotaAssinante>
                  <Metricas />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/pedidos"
              element={
                <RotaAssinante>
                  <PedidosCopia />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/produtos/novo"
              element={
                <RotaAssinante>
                  <AdicionarProduto />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/produtos/:produtoId/editar"
              element={
                <RotaAssinante>
                  <EditarProduto />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/produtos/:produtoId/variacoes"
              element={
                <RotaAssinante>
                  <VariacoesProduto />
                </RotaAssinante>
              }
            />

            <Route
              path="/admin/configuracoes"
              element={
                <RotaAssinante>
                  <ConfiguracoesEmpresa />
                </RotaAssinante>
              }
            />

            <Route
              path="/cadastro"
              element={<Navigate to="/" replace />}
            />

            <Route
              path="/planos"
              element={<Navigate to="/" replace />}
            />

            <Route
              path="/assinar"
              element={<Navigate to="/" replace />}
            />

            <Route
              path="/pagamento-sucesso"
              element={<Navigate to="/" replace />}
            />

            <Route
              path="/minha-assinatura"
              element={<Navigate to="/admin" replace />}
            />

            <Route
  path="/plataforma"
  element={
    <RotaProtegida>
      <AdminPlataforma />
    </RotaProtegida>
  }
/>

            <Route
              path="*"
              element={<Navigate to="/" replace />}
            />
          </Routes>
          </Suspense>
        </BrowserRouter>
      </CarrinhoProvider>
    </AuthProvider>
   
  );
}

export default App;