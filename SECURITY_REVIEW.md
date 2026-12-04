# Security Review — Albion API

**Data:** 2026-12-04 · **Branch:** `security/sast-sca-review` · **Escopo:** `server.js` (Express) + frontend em `public/`

## Resumo

| Etapa | Ferramenta | Achados | Reais | Falsos positivos / não exploráveis |
|---|---|---|---|---|
| SCA | `npm audit` (npm 11.20) | 8 pacotes (2 critical, 4 high, 2 moderate) | 4 | 4 (código vulnerável não é alcançado pela aplicação) |
| SAST | Semgrep 1.188 (`auto`, `p/javascript`, `p/nodejs`, `p/owasp-top-ten`, `p/secrets`, `p/xss`, 221 regras) | 1 | 0 | 1 |
| Revisão manual | leitura de código guiada pelas perguntas de triagem | 7 | 7 | — |

**Depois das correções:** `npm audit` → 0 vulnerabilidades · Semgrep → 0 achados · os 10 casos de ataque abaixo retornam 400/404 e as rotas normais continuam funcionando.

> Lição principal: o Semgrep encontrou **1 achado, e era falso positivo**. As falhas reais deste projeto
> (prototype key, injeção de caminho na URL externa, XSS via dados da API externa) só apareceram na leitura
> manual seguindo o fluxo *entrada do usuário → ponto perigoso*. SAST sozinho não basta.

## Critério de triagem

Para cada achado:
1. O dado vem do usuário? (`req.params`, `req.query`, body, input do navegador, resposta da API externa)
2. Chega a um ponto perigoso? (URL de requisição externa, estado global, `innerHTML`, resposta de erro)
3. Já existe validação no caminho?
4. Roda em produção?

---

## 1. SCA — dependências (`npm audit`)

Todas as dependências são de produção (o projeto não tem devDependencies).

| Pacote | Sev. | Versão → corrigida | Alcançável? | Veredito |
|---|---|---|---|---|
| `qs` (via express) | moderate | 6.13.0 → 6.16.2 | **Sim.** O Express faz o parse de toda query string com `qs`; o bypass de `arrayLimit` permite DoS remoto sem autenticação. | **Real** |
| `express` / `body-parser` | high | 4.21.2 → 4.22.3 / 1.20.3 → 1.20.9 | **Sim.** Herdam a falha do `qs`; `express.json()` está em uso. | **Real** |
| `path-to-regexp` (via express) | high | 0.1.12 → 0.1.13 | Possível. Usado no roteamento de todas as rotas (ReDoS com múltiplos parâmetros). | **Real** (baixo impacto) |
| `axios` | high | 1.8.4 → 1.22.0 | Parcial. Usado no servidor só para GET em hosts fixos; sem proxy configurado e sem fonte de prototype pollution. O DoS por resposta sem limite de tamanho é plausível se a API externa for maliciosa. | **Real** (baixa explorabilidade; dependência direta, atualização barata) |
| `form-data` (via axios) | critical | 4.0.2 → 4.0.6 | **Não.** Só é usado para uploads multipart; a aplicação não envia multipart. | Não explorável |
| `follow-redirects` (via axios) | moderate | 1.15.9 → 1.16.3 | **Não.** A falha vaza headers de autenticação em redirects; a aplicação não envia headers de autenticação. | Não explorável |
| `proxy-addr` (via express) | critical | 2.0.7 → 2.0.8 | **Não.** Só afeta apps com `trust proxy` configurado, e este não tem. | Não explorável |

**Correção:** `npm audit fix` (sem `--force`). Todas as atualizações são minor/patch, sem breaking change. Atualizei mesmo os não exploráveis porque o custo é zero, e "não explorável hoje" deixa de valer quando alguém liga `trust proxy` ou passa a enviar um token.

## 2. SAST — Semgrep

| Regra | Local | Veredito | Justificativa |
|---|---|---|---|
| `express-check-csurf-middleware-usage` (INFO) | `server.js:7` | **Falso positivo** | CSRF explora a sessão/cookie da vítima. A API não usa cookies, sessão nem autenticação, então não há credencial a sequestrar: qualquer pessoa já pode chamar as rotas diretamente. Suprimido com `// nosemgrep` e justificativa no código. O risco real da rota `POST /servidor` é outro (ver M1). |

O `p/express` não existe mais no registro do Semgrep (HTTP 404); as regras de Express vêm no `auto`.

## 3. Revisão manual

Todos os achados foram confirmados com uma prova de conceito contra o servidor rodando (antes → depois).

### M1 — Chave de protótipo em `POST /servidor/:regiao` derruba o servidor para todos · **Alta**
- **Fluxo:** `req.params.regiao` → `SERVIDORES[regiao]` → `servidorAtual` (estado **global**) → base URL de todas as chamadas.
- **Problema:** `SERVIDORES["constructor"]` é truthy (herdado de `Object.prototype`), então a validação passa. A partir daí, `getApiBase()` devolve uma função, toda URL fica inválida e **todas as rotas de preço falham para todos os usuários** até alguém chamar a rota de novo com uma região válida. A rota não tem autenticação e é um "simple request", então qualquer pessoa ou página pode dispará-la.
- **PoC:** `POST /servidor/constructor` → `200 {"servidor":"constructor"}`; depois, `GET /ouro/atual` → `500` (`TypeError: Invalid URL`).
- **Correção:** `Object.prototype.hasOwnProperty.call()` (helper `temChave`). Agora retorna `400`.
- O mesmo padrão existia em `cadeiasRefino[categoria]` (gerava IDs `T4_undefined`) e `receitasComida[itemId]` (500 com stack); corrigido nos três.

### M2 — Injeção de caminho e parâmetros na URL da API externa · **Média**
- **Fluxo:** `req.params.itemId`, `req.query.cidade`, `req.query.escala`, `req.query.count` → interpolados sem validação em `${getApiBase()}/api/v2/stats/.../${itemId}.json?locations=${cidade}...` → `axios.get`.
- **Rotas:** `/historico/:itemId`, `/transporte/:itemId`, `/ouro/historico`.
- **Problema:** `..%2F..%2F` faz o servidor requisitar caminhos arbitrários no host externo, e `cidade=X%26param%3Dvalor` injeta parâmetros. O host continua fixo, então não é SSRF completo, mas o servidor vira um proxy aberto para qualquer caminho da API externa.
- **PoC:** `/transporte/..%2F..%2F..%2Fx` → o servidor fez a requisição e recebeu 404 do host externo.
- **Correção:** allowlist. `itemId` precisa casar com `^[A-Z0-9_@]{1,100}$` (validei que os 11.491 IDs de `items.json` casam); `cidade` precisa estar na lista de cidades; `escala` ∈ {1, 6, 24}; `count` inteiro entre 1 e 720.
- Já eram seguras (validação existente): `/precos-por-id` (ID precisa existir em `items.json`), `/craft/calcular` (ID precisa ser uma receita) e `/refino/*` (IDs montados no servidor).

### M3 — XSS no frontend via `innerHTML` · **Média**
- **Fluxo:** dados da API externa (`city`, repassados em `/arbitragem` e `/transporte`), nomes de itens e mensagens de erro → template string → `innerHTML`.
- **Problema:** a API `albion-online-data.com` é **de terceiros e alimentada pela comunidade**, ou seja, fonte não confiável. Nada era escapado. Além disso, a lista "Você quis dizer" montava `onclick="...value='${nome}'..."`, e há itens reais com aspas no nome (ex.: `Carga de Emote de Vitória 'Coberto de vegetação'`, `Entrega: "O Pacote"`), o que já quebrava o HTML hoje.
- **Correção:** helper `esc()` aplicado a todo valor dinâmico inserido via `innerHTML`; a lista de sugestões passou a usar `data-nome` (escapado) com `addEventListener`, sem `onclick` inline; parâmetros de URL no frontend passam por `encodeURIComponent`/`URLSearchParams`.
- Reflexo do termo digitado (`Nenhum item encontrado para "${termo}"`): só é self-XSS (sem parâmetro de URL que o injete), mas foi escapado também.

### M4 — CORS `origin: '*'` · **Baixa**
- O frontend é servido pelo próprio Express, então não há motivo para liberar qualquer origem. Agora só `http://localhost:3000` e `http://127.0.0.1:3000` são permitidos por padrão, e outras origens podem ser configuradas via `ALLOWED_ORIGINS`.
- **Risco aceito/limitado:** os dados são públicos e não há cookies, então o impacto do `*` era baixo. A mudança é defesa em profundidade e impede que outros sites usem esta instância como proxy pelo navegador do visitante.

### M5 — Vazamento de detalhes internos em erros · **Baixa**
- 4 rotas devolviam `details: error.message` (ex.: `receita.map is not a function...`). Removido; o detalhe continua no log do servidor. As mensagens 404 também deixaram de refletir a entrada do usuário.

### M6 — Validação numérica fraca (`parseInt` + `NaN`) · **Baixa**
- `/refino/calcular/metal/abc` passava a checagem (`NaN < 2` é `false`) e devolvia `TNaN_METALBAR`. `qtd` não tinha limite, embora o comentário dissesse 1–9999.
- **Correção:** helper `inteiroNoIntervalo()` para `tier`, `enc`, `qtd` e `count`.

### M7 — Chamadas externas sem timeout · **Baixa**
- Se a API externa travasse, as requisições ficavam presas indefinidamente. Adicionado `axios.defaults.timeout = 10000`.

---

## Prova de conceito: antes × depois

| # | Requisição | Antes | Depois |
|---|---|---|---|
| 1 | `POST /servidor/constructor` | 200, servidor quebrado globalmente | 400 |
| 2 | `GET /transporte/..%2F..%2F..%2Fx` | requisição a caminho arbitrário no host externo | 400 |
| 3 | `GET /historico/T4_BAG?cidade=Caerleon%26qualities%3D5` | parâmetro injetado | 400 |
| 4 | `GET /craft/calcular/constructor` | 500 com `details` interno | 404 |
| 5 | `GET /refino/calcular/metal/abc` | 200 `TNaN_METALBAR` | 400 |
| 6 | `GET /refino/calcular/constructor/4` | 200 `T4_undefined` | 400 |
| 7 | `GET /ouro/historico?count=abc` | repassado para a API externa | 400 |
| 8 | `GET /health` com `Origin: https://evil.example` | `Access-Control-Allow-Origin: *` | sem header CORS |

Regressão funcional verificada: `/craft/calcular`, `/refino/calcular`, `/refino/comparar`, `/transporte`, `/historico`, `/ouro/historico`, `POST /servidor/europe` e `/` continuam respondendo 200 com dados corretos.

## Recomendações não implementadas (fora do escopo deste PR)

1. **Rate limiting** (`express-rate-limit`): hoje qualquer cliente pode usar o servidor como proxy ilimitado para a API externa e fazer o IP ser bloqueado lá.
2. **`POST /servidor` muda estado global:** um usuário troca a região de todos. O ideal é a região ser parâmetro por requisição (query `?servidor=`) ou ficar no cliente.
3. **Headers de segurança / CSP** (`helmet`): exige primeiro remover os `onclick`/`onchange` inline restantes do `index.html` para a CSP não quebrar a página.
4. **CI:** `npm audit --omit=dev --audit-level=high` e `semgrep ci` em cada PR, e Dependabot para as atualizações.

## Como reproduzir

```bash
npm install
npm audit --omit=dev
semgrep scan --config auto --config p/javascript --config p/nodejs \
             --config p/owasp-top-ten --config p/secrets --config p/xss --exclude node_modules .
```
