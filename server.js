const express = require("express"); // Importando o express (framework de servidores web em node)
const axios = require("axios"); //Importando Axios, (Bibliotexa  para fazer requisições http))
const cors = require("cors"); //  Importando o CORS, (permite que o nosso servidor seja acessado por outras aplicações)
const fs = require("fs"); //  Importando o módulo fs, que nos permite ler e manipular arquivos 

// nosemgrep: javascript.express.security.audit.express-check-csurf-middleware-usage.express-check-csurf-middleware-usage -- API sem cookies/sessão/autenticação: CSRF não se aplica (ver SECURITY_REVIEW.md)
const app = express(); // criando uma instância do Express, que será usada para configurar nosso servidor.
const PORT = 3000;  // Aqui estamos definindo a porta onde o servidor vai rodar.

// Servidores regionais da API do Albion
const SERVIDORES = {
    west: "https://west.albion-online-data.com",
    east: "https://east.albion-online-data.com",
    europe: "https://europe.albion-online-data.com"
};
let servidorAtual = "west"; // padrão

// Função que retorna a base URL do servidor atual
function getApiBase() {
    return SERVIDORES[servidorAtual];
}

// ==================== VALIDAÇÃO DE ENTRADA (segurança) ====================

// Verifica se a chave é própria do objeto (evita "constructor", "__proto__", "toString"...)
function temChave(obj, chave) {
    return Object.prototype.hasOwnProperty.call(obj, chave);
}

// IDs do Albion só têm letras maiúsculas, números, "_" e "@" (ex: T4_MAIN_SWORD@1)
const ITEM_ID_REGEX = /^[A-Z0-9_@]{1,100}$/;
function idValido(id) {
    return typeof id === "string" && ITEM_ID_REGEX.test(id);
}

const CIDADES_VALIDAS = ["Caerleon", "Bridgewatch", "Fort Sterling", "Lymhurst", "Martlock", "Thetford", "Black Market"];
const ESCALAS_VALIDAS = ["1", "6", "24"];

// Converte para inteiro dentro de [min, max]. Retorna o padrão se vazio e null se inválido.
function inteiroNoIntervalo(valor, padrao, min, max) {
    if (valor === undefined || valor === "") return padrao;
    if (!/^\d+$/.test(String(valor))) return null;
    const n = Number(valor);
    return n >= min && n <= max ? n : null;
}

// Timeout nas chamadas à API externa para não prender requisições indefinidamente
axios.defaults.timeout = 10000;

// O frontend é servido por este mesmo servidor, então só liberamos as origens locais.
// Para outras origens, defina ALLOWED_ORIGINS="https://meusite.com,https://outro.com"
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || `http://localhost:${PORT},http://127.0.0.1:${PORT}`)
    .split(",").map(o => o.trim()).filter(Boolean);

app.use(cors({
    origin: ALLOWED_ORIGINS,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type']
  })); // CORS restrito às origens permitidas (antes era origin: '*', qualquer site).

app.use(express.json()); //  Express para interpretar requisições com JSON.
app.use(express.static("public")); // Aqui estamos configurando o servidor para servir arquivos estáticos da pasta "public".

let items = []; //  Um array vazio para armazenar os itens.
try { //  Estamos tentando ler o arquivo items.json e armazenar os dados na variável items. Se der erro, o servidor exibe uma mensagem e encerra.
    items = JSON.parse(fs.readFileSync("items.json", "utf-8")); //Estamos lendo o arquivo items.json e convertendo seu conteúdo (que está em formato de texto) para um objeto JavaScript usando JSON.parse(). O encoding "utf-8" garante que os caracteres sejam lidos corretamente.
    if (!Array.isArray(items)) { // verificando se os dados carregados do arquivo são um array.
        console.error("O arquivo items.json não contém um array válido");
        process.exit(1);
    }
    console.log(`Carregados ${items.length} itens do arquivo JSON`);
} catch (err) {
    console.error("Erro ao carregar items.json:", err);
    process.exit(1);
}

// Função para normalizar texto (remove acentos e coloca em minúsculas)
function normalizarTexto(texto) { // Criando uma função que transforma o texto para minúsculas, remove acentos e espaços extras, facilitando a busca de itens.
    return texto.toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .trim();
}

// Rota para buscar preços pelo ID do item (ex: T4_MAIN_SWORD, T4_MAIN_SWORD@1)
app.get("/precos-por-id/:itemId", async (req, res) => {
    try {
        const itemID = req.params.itemId;
        const itemEncontrado = items.find(i => i.UniqueName === itemID);

        if (!itemEncontrado) {
            return res.status(404).json({ error: "Item não encontrado." });
        }

        const cidades = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford,Black Market";
        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${itemID}.json?locations=${cidades}`;

        const response = await axios.get(apiUrl);

        // Extrair tier e encantamento do ID
        const tier = itemID.match(/^T(\d)/)?.[1] || '';
        const encantamento = itemID.includes('@') ? itemID.split('@')[1] : '0';

        const precosPorCidade = response.data.map(entrada => ({
            cidade: entrada.city,
            qualidade: entrada.quality,
            preco_minimo_venda: entrada.sell_price_min,
            preco_maximo_venda: entrada.sell_price_max,
            preco_minimo_compra: entrada.buy_price_min,
            preco_maximo_compra: entrada.buy_price_max,
            atualizado_venda: entrada.sell_price_min_date,
            atualizado_compra: entrada.buy_price_min_date
        }));

        res.json({
            item: itemEncontrado.LocalizedNames["PT-BR"],
            item_id: itemID,
            tier: tier,
            encantamento: encantamento,
            precos: precosPorCidade
        });
    } catch (error) {
        console.error("Erro na rota /precos-por-id:", error);
        res.status(500).json({ error: "Erro ao processar a requisição" });
    }
});

// Rota para buscar preços pelo nome PT-BR (retorna todas as variações: tiers e encantamentos)
app.get("/precos/:item", async (req, res) => {
    try {
        const itemNome = normalizarTexto(req.params.item);

        // Buscar TODOS os itens que tem esse nome PT-BR (inclui todos os tiers e encantamentos)
        const itensEncontrados = items.filter(i => {
            const nomePtBr = i.LocalizedNames?.["PT-BR"];
            return nomePtBr && normalizarTexto(nomePtBr) === itemNome;
        });

        if (itensEncontrados.length === 0) {
            return res.status(404).json({
                error: "Item não encontrado.",
                suggestion: "Use a rota /buscar-itens para encontrar itens similares"
            });
        }

        // Retornar a lista de variações para o frontend escolher
        const variacoes = itensEncontrados.map(item => {
            const id = item.UniqueName;
            const tier = id.match(/^T(\d)/)?.[1] || '';
            const encantamento = id.includes('@') ? id.split('@')[1] : '0';
            return {
                nome: item.LocalizedNames["PT-BR"],
                id: id,
                tier: tier,
                encantamento: encantamento
            };
        });

        res.json({ variacoes });
    } catch (error) {
        console.error("Erro na rota /precos:", error);
        res.status(500).json({ error: "Erro ao processar a requisição" });
    }
});

// Rota para buscar itens similares (autocomplete)
app.get("/buscar-itens/:termo", (req, res) => {
    try {
        const termo = normalizarTexto(req.params.termo);

        // Primeiro filtra todos que batem com o termo
        const resultados = items.filter(i => {
            const nome = i.LocalizedNames?.["PT-BR"];
            return nome && normalizarTexto(nome).includes(termo);
        });

        // Depois agrupa por nome PT-BR para não repetir encantamentos
        const nomesVistos = new Set();
        const resultadosUnicos = resultados.filter(item => {
            const nome = item.LocalizedNames["PT-BR"];
            if (nomesVistos.has(nome)) return false;
            nomesVistos.add(nome);
            return true;
        }).slice(0, 20); // Limita a 20 resultados únicos

        res.json(resultadosUnicos.map(item => ({
            nome: item.LocalizedNames["PT-BR"],
            id: item.UniqueName
        })));
    } catch (error) {
        console.error("Erro na rota /buscar-itens:", error);
        res.status(500).json({ error: "Erro ao buscar itens" });
    }
});

// Rota para listar todos os itens disponíveis
app.get("/todos-itens", (req, res) => {
    try {
        const itensPtBr = items.map(item => ({
            nome: item.LocalizedNames["PT-BR"],
            id: item.UniqueName
        }));
        res.json(itensPtBr);
    } catch (error) {
        console.error("Erro na rota /todos-itens:", error);
        res.status(500).json({ error: "Erro ao listar itens" });
    }
});

// ==================== SISTEMA DE CÁLCULO DE REFINO ====================

// Mapa de receitas de refino: recurso bruto → recurso refinado
// No Albion, refinar precisa de: 1x recurso bruto (mesmo tier) + 1x recurso refinado (tier anterior)
const cadeiasRefino = {
    metal:  { bruto: "ORE",   refinado: "METALBAR" },
    couro:  { bruto: "HIDE",  refinado: "LEATHER" },
    tecido: { bruto: "FIBER", refinado: "CLOTH" },
    madeira:{ bruto: "WOOD",  refinado: "PLANKS" },
    pedra:  { bruto: "ROCK",  refinado: "STONEBLOCK" }
};

// Rota que lista as categorias de refino disponíveis
app.get("/refino/categorias", (req, res) => {
    const categorias = Object.keys(cadeiasRefino).map(cat => {
        const cadeia = cadeiasRefino[cat];
        // Pegar nomes PT-BR dos tiers 4-8 como exemplo
        const exemplos = [];
        for (let t = 2; t <= 8; t++) {
            const id = `T${t}_${cadeia.refinado}`;
            const item = items.find(i => i.UniqueName === id);
            if (item) {
                exemplos.push({
                    tier: t,
                    nome: item.LocalizedNames["PT-BR"],
                    id: id
                });
            }
        }
        return { categoria: cat, itens: exemplos };
    });
    res.json(categorias);
});

// Função auxiliar para montar IDs com encantamento
// Ex: montarIdEnc("T4", "METALBAR", 2) => "T4_METALBAR_LEVEL2@2"
// Ex: montarIdEnc("T4", "METALBAR", 0) => "T4_METALBAR"
function montarIdEnc(tierPrefix, tipo, enc) {
    if (enc > 0) return `${tierPrefix}_${tipo}_LEVEL${enc}@${enc}`;
    return `${tierPrefix}_${tipo}`;
}

// Rota para calcular lucro de refino com encantamento e quantidade
// Query params: ?enc=0-4 e ?qtd=1-9999
app.get("/refino/calcular/:categoria/:tier", async (req, res) => {
    try {
        const { categoria, tier } = req.params;
        const tierNum = inteiroNoIntervalo(tier, null, 2, 8);
        const enc = inteiroNoIntervalo(req.query.enc, 0, 0, 4);  // encantamento (0-4)
        const qtd = inteiroNoIntervalo(req.query.qtd, 1, 1, 9999);  // quantidade

        if (tierNum === null) {
            return res.status(400).json({ error: "Tier deve ser entre 2 e 8" });
        }
        if (enc === null) {
            return res.status(400).json({ error: "Encantamento deve ser entre 0 e 4" });
        }
        if (qtd === null) {
            return res.status(400).json({ error: "Quantidade deve ser entre 1 e 9999" });
        }

        if (!temChave(cadeiasRefino, categoria)) {
            return res.status(400).json({ error: `Categoria inválida. Use: ${Object.keys(cadeiasRefino).join(", ")}` });
        }
        const cadeia = cadeiasRefino[categoria];

        // IDs dos itens envolvidos no refino (com encantamento)
        const idRefinado = montarIdEnc(`T${tierNum}`, cadeia.refinado, enc);
        const idBruto = montarIdEnc(`T${tierNum}`, cadeia.bruto, enc);
        // O recurso refinado do tier anterior: T3 e abaixo não tem encantamento
        const tierAnterior = tierNum - 1;
        const encAnterior = tierAnterior >= 4 ? enc : 0;
        const idRefinadoAnterior = tierNum > 2 ? montarIdEnc(`T${tierAnterior}`, cadeia.refinado, encAnterior) : null;

        // Buscar nomes PT-BR
        const nomeRefinado = getNomePtBr(idRefinado);
        const nomeBruto = getNomePtBr(idBruto);
        const nomeRefinadoAnterior = idRefinadoAnterior ? getNomePtBr(idRefinadoAnterior) : null;

        // Buscar preços
        const cidades = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford";
        const idsParaBuscar = [idRefinado, idBruto];
        if (idRefinadoAnterior) idsParaBuscar.push(idRefinadoAnterior);

        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${idsParaBuscar.join(",")}.json?locations=${cidades}&qualities=1`;
        const response = await axios.get(apiUrl);

        const precosPorItemCidade = {};
        response.data.forEach(entrada => {
            const chave = `${entrada.item_id}_${entrada.city}`;
            if (!precosPorItemCidade[chave] || entrada.sell_price_min < precosPorItemCidade[chave].sell_price_min) {
                precosPorItemCidade[chave] = entrada;
            }
        });

        const cidadesLista = ["Caerleon", "Bridgewatch", "Fort Sterling", "Lymhurst", "Martlock", "Thetford"];
        const resultados = cidadesLista.map(cidade => {
            const precoRefinadoUn = precosPorItemCidade[`${idRefinado}_${cidade}`]?.sell_price_min || 0;
            const precoBrutoUn = precosPorItemCidade[`${idBruto}_${cidade}`]?.sell_price_min || 0;
            const precoAnteriorUn = idRefinadoAnterior
                ? (precosPorItemCidade[`${idRefinadoAnterior}_${cidade}`]?.sell_price_min || 0)
                : 0;

            // Multiplicar pela quantidade
            const custoTotalUn = precoBrutoUn + precoAnteriorUn;
            const lucroUn = precoRefinadoUn - custoTotalUn;
            const custoTotal = custoTotalUn * qtd;
            const receitaTotal = precoRefinadoUn * qtd;
            const lucroTotal = lucroUn * qtd;
            const margemPct = custoTotalUn > 0 ? ((lucroUn / custoTotalUn) * 100).toFixed(2) : 0;

            return {
                cidade,
                preco_resultado_un: precoRefinadoUn,
                preco_bruto_un: precoBrutoUn,
                preco_refinado_anterior_un: precoAnteriorUn,
                custo_total_un: custoTotalUn,
                lucro_un: lucroUn,
                preco_resultado: receitaTotal,
                preco_bruto: precoBrutoUn * qtd,
                preco_refinado_anterior: precoAnteriorUn * qtd,
                custo_total: custoTotal,
                lucro: lucroTotal,
                margem: margemPct
            };
        });

        res.json({
            categoria,
            tier: tierNum,
            encantamento: enc,
            quantidade: qtd,
            resultado: { id: idRefinado, nome: nomeRefinado },
            ingredientes: [
                { id: idBruto, nome: nomeBruto, quantidade: qtd },
                ...(idRefinadoAnterior ? [{ id: idRefinadoAnterior, nome: nomeRefinadoAnterior, quantidade: qtd }] : [])
            ],
            cidades: resultados
        });
    } catch (error) {
        console.error("Erro na rota /refino/calcular:", error);
        res.status(500).json({ error: "Erro ao calcular refino" });
    }
});

// ==================== SISTEMA DE CÁLCULO DE COMIDA E POÇÕES ====================

// Receitas de comida do Albion Online
// Formato: resultado → [{ id, quantidade }]
const receitasComida = {
    // === SOPAS (buff de HP regen) ===
    "T1_MEAL_SOUP":      [{ id: "T1_CARROT", qtd: 8 }],
    "T3_MEAL_SOUP":      [{ id: "T3_WHEAT", qtd: 8 }],
    "T5_MEAL_SOUP":      [{ id: "T5_CABBAGE", qtd: 8 }],
    // Sopas de peixe
    "T1_MEAL_SOUP_FISH": [{ id: "T1_FISH_FRESHWATER_ALL_COMMON", qtd: 8 }],
    "T3_MEAL_SOUP_FISH": [{ id: "T3_FISH_FRESHWATER_ALL_COMMON", qtd: 8 }],
    "T5_MEAL_SOUP_FISH": [{ id: "T5_FISH_FRESHWATER_ALL_COMMON", qtd: 8 }],

    // === SALADAS (buff de crafting) ===
    "T2_MEAL_SALAD":     [{ id: "T2_BEAN", qtd: 8 }],
    "T4_MEAL_SALAD":     [{ id: "T4_TURNIP", qtd: 8 }],
    "T6_MEAL_SALAD":     [{ id: "T6_POTATO", qtd: 8 }],
    // Saladas de peixe
    "T2_MEAL_SALAD_FISH":[{ id: "T2_FISH_SALTWATER_ALL_COMMON", qtd: 8 }],
    "T4_MEAL_SALAD_FISH":[{ id: "T4_FISH_SALTWATER_ALL_COMMON", qtd: 8 }],
    "T6_MEAL_SALAD_FISH":[{ id: "T6_FISH_SALTWATER_ALL_COMMON", qtd: 8 }],

    // === SANDUÍCHES (buff de gathering) ===
    "T3_MEAL_SANDWICH":  [{ id: "T4_BREAD", qtd: 6 }, { id: "T3_MEAT", qtd: 6 }],
    "T5_MEAL_SANDWICH":  [{ id: "T4_BREAD", qtd: 6 }, { id: "T5_MEAT", qtd: 6 }],
    "T7_MEAL_SANDWICH":  [{ id: "T4_BREAD", qtd: 6 }, { id: "T7_MEAT", qtd: 6 }],
    // Sanduíches de peixe
    "T3_MEAL_SANDWICH_FISH": [{ id: "T4_BREAD", qtd: 6 }, { id: "T3_FISH_FRESHWATER_ALL_COMMON", qtd: 6 }],
    "T5_MEAL_SANDWICH_FISH": [{ id: "T4_BREAD", qtd: 6 }, { id: "T5_FISH_FRESHWATER_ALL_COMMON", qtd: 6 }],
    "T7_MEAL_SANDWICH_FISH": [{ id: "T4_BREAD", qtd: 6 }, { id: "T7_FISH_FRESHWATER_ALL_COMMON", qtd: 6 }],

    // === ENSOPADOS (buff de combate) ===
    "T4_MEAL_STEW":      [{ id: "T4_MEAT", qtd: 6 }, { id: "T4_TURNIP", qtd: 6 }],
    "T6_MEAL_STEW":      [{ id: "T6_MEAT", qtd: 6 }, { id: "T6_POTATO", qtd: 6 }],
    "T8_MEAL_STEW":      [{ id: "T8_MEAT", qtd: 6 }, { id: "T8_PUMPKIN", qtd: 6 }],
    // Ensopados de peixe
    "T4_MEAL_STEW_FISH": [{ id: "T4_FISH_SALTWATER_ALL_COMMON", qtd: 6 }, { id: "T4_TURNIP", qtd: 6 }],
    "T6_MEAL_STEW_FISH": [{ id: "T6_FISH_SALTWATER_ALL_COMMON", qtd: 6 }, { id: "T6_POTATO", qtd: 6 }],
    "T8_MEAL_STEW_FISH": [{ id: "T8_FISH_SALTWATER_ALL_COMMON", qtd: 6 }, { id: "T8_PUMPKIN", qtd: 6 }],

    // === OMELETES (buff de gathering yield) ===
    "T3_MEAL_OMELETTE":  [{ id: "T3_WHEAT", qtd: 4 }, { id: "T4_BUTTER", qtd: 4 }],
    "T5_MEAL_OMELETTE":  [{ id: "T5_CABBAGE", qtd: 4 }, { id: "T6_BUTTER", qtd: 4 }],
    "T7_MEAL_OMELETTE":  [{ id: "T7_CORN", qtd: 4 }, { id: "T8_BUTTER", qtd: 4 }],

    // === TORTAS / PIES (buff de combat/PvE) ===
    "T4_MEAL_PIE":       [{ id: "T3_FLOUR", qtd: 6 }, { id: "T4_BUTTER", qtd: 4 }, { id: "T4_MEAT", qtd: 4 }],
    "T6_MEAL_PIE":       [{ id: "T3_FLOUR", qtd: 6 }, { id: "T6_BUTTER", qtd: 4 }, { id: "T6_MEAT", qtd: 4 }],
    "T8_MEAL_PIE":       [{ id: "T3_FLOUR", qtd: 6 }, { id: "T8_BUTTER", qtd: 4 }, { id: "T8_MEAT", qtd: 4 }],

    // Pão e Farinha
    "T4_BREAD":          [{ id: "T3_FLOUR", qtd: 8 }],
    "T3_FLOUR":          [{ id: "T3_WHEAT", qtd: 8 }],

    // Manteiga
    "T4_BUTTER":         [{ id: "T4_MILK", qtd: 8 }],
    "T6_BUTTER":         [{ id: "T6_MILK", qtd: 8 }],
    "T8_BUTTER":         [{ id: "T8_MILK", qtd: 8 }],
};

// Receitas de poções
const receitasPotion = {
    "T2_POTION_HEAL":     [{ id: "T2_AGARIC", qtd: 5 }],
    "T4_POTION_HEAL":     [{ id: "T4_BURDOCK", qtd: 5 }],
    "T6_POTION_HEAL":     [{ id: "T6_FOXGLOVE", qtd: 5 }],
    "T2_POTION_ENERGY":   [{ id: "T2_AGARIC", qtd: 5 }],
    "T4_POTION_ENERGY":   [{ id: "T4_BURDOCK", qtd: 5 }],
    "T6_POTION_ENERGY":   [{ id: "T6_FOXGLOVE", qtd: 5 }],
    "T5_POTION_REVIVE":   [{ id: "T5_TEASEL", qtd: 5 }],
    "T7_POTION_REVIVE":   [{ id: "T7_MULLEIN", qtd: 5 }],
    "T5_POTION_STONESKIN":[{ id: "T5_TEASEL", qtd: 5 }],
    "T7_POTION_STONESKIN":[{ id: "T7_MULLEIN", qtd: 5 }],
    "T3_POTION_SLOWFIELD":[{ id: "T3_COMFREY", qtd: 5 }],
    "T5_POTION_SLOWFIELD":[{ id: "T5_TEASEL", qtd: 5 }],
    "T7_POTION_SLOWFIELD":[{ id: "T7_MULLEIN", qtd: 5 }],
};

// Função auxiliar para buscar nome PT-BR de um item pelo ID
function getNomePtBr(itemId) {
    return items.find(i => i.UniqueName === itemId)?.LocalizedNames?.["PT-BR"] || itemId;
}

// Rota que lista todas as receitas de comida disponíveis
app.get("/craft/comidas", (req, res) => {
    const lista = Object.keys(receitasComida).map(id => ({
        id,
        nome: getNomePtBr(id),
        ingredientes: receitasComida[id].map(ing => ({
            id: ing.id,
            nome: getNomePtBr(ing.id),
            quantidade: ing.qtd
        }))
    }));
    res.json(lista);
});

// Rota que lista todas as receitas de poção disponíveis
app.get("/craft/pocoes", (req, res) => {
    const lista = Object.keys(receitasPotion).map(id => ({
        id,
        nome: getNomePtBr(id),
        ingredientes: receitasPotion[id].map(ing => ({
            id: ing.id,
            nome: getNomePtBr(ing.id),
            quantidade: ing.qtd
        }))
    }));
    res.json(lista);
});

// Rota genérica para calcular lucro de craft (comida ou poção)
// Query param: ?qtd=1 (quantidade de crafts)
app.get("/craft/calcular/:itemId", async (req, res) => {
    try {
        const itemId = req.params.itemId;
        const qtd = inteiroNoIntervalo(req.query.qtd, 1, 1, 9999);
        if (qtd === null) {
            return res.status(400).json({ error: "Quantidade deve ser entre 1 e 9999" });
        }
        const receita = temChave(receitasComida, itemId) ? receitasComida[itemId]
            : temChave(receitasPotion, itemId) ? receitasPotion[itemId]
            : null;

        if (!receita) {
            return res.status(404).json({ error: "Receita não encontrada." });
        }

        const cidades = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford";

        const todosIds = [itemId, ...receita.map(r => r.id)];
        const idsUnicos = [...new Set(todosIds)];

        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${idsUnicos.join(",")}.json?locations=${cidades}&qualities=1`;
        const response = await axios.get(apiUrl);

        const precos = {};
        response.data.forEach(entrada => {
            const chave = `${entrada.item_id}_${entrada.city}`;
            if (!precos[chave] || (entrada.sell_price_min > 0 && entrada.sell_price_min < (precos[chave].sell_price_min || Infinity))) {
                precos[chave] = entrada;
            }
        });

        const cidadesLista = ["Caerleon", "Bridgewatch", "Fort Sterling", "Lymhurst", "Martlock", "Thetford"];
        const resultados = cidadesLista.map(cidade => {
            const precoResultadoUn = precos[`${itemId}_${cidade}`]?.sell_price_min || 0;

            const ingredientesDetalhes = receita.map(ing => {
                const precoUn = precos[`${ing.id}_${cidade}`]?.sell_price_min || 0;
                return {
                    id: ing.id,
                    nome: getNomePtBr(ing.id),
                    quantidade: ing.qtd * qtd,
                    preco_unitario: precoUn,
                    preco_total: precoUn * ing.qtd * qtd
                };
            });

            const custoTotalUn = receita.reduce((sum, ing) => {
                const precoUn = precos[`${ing.id}_${cidade}`]?.sell_price_min || 0;
                return sum + precoUn * ing.qtd;
            }, 0);

            const custoTotal = custoTotalUn * qtd;
            const receitaTotal = precoResultadoUn * qtd;
            const lucro = receitaTotal - custoTotal;
            const margem = custoTotalUn > 0 ? (((precoResultadoUn - custoTotalUn) / custoTotalUn) * 100).toFixed(2) : "0";

            return {
                cidade,
                preco_resultado: receitaTotal,
                ingredientes: ingredientesDetalhes,
                custo_total: custoTotal,
                lucro,
                margem
            };
        });

        res.json({
            item: getNomePtBr(itemId),
            item_id: itemId,
            quantidade: qtd,
            receita: receita.map(r => ({ id: r.id, nome: getNomePtBr(r.id), quantidade: r.qtd * qtd })),
            cidades: resultados
        });
    } catch (error) {
        console.error("Erro na rota /craft/calcular:", error);
        res.status(500).json({ error: "Erro ao calcular craft" });
    }
});

// ==================== SERVIDOR REGIONAL ====================

// Rota para trocar servidor
app.post("/servidor/:regiao", (req, res) => {
    const regiao = req.params.regiao;
    if (!temChave(SERVIDORES, regiao)) {
        return res.status(400).json({ error: "Servidor inválido. Use: west, east, europe" });
    }
    servidorAtual = regiao;
    res.json({ servidor: servidorAtual, url: SERVIDORES[servidorAtual] });
});

// Rota para ver servidor atual
app.get("/servidor", (req, res) => {
    res.json({ servidor: servidorAtual, url: SERVIDORES[servidorAtual] });
});

// ==================== COTAÇÃO DO OURO ====================

// Rota para preço atual do ouro
app.get("/ouro/atual", async (req, res) => {
    try {
        const apiUrl = `${getApiBase()}/api/v2/stats/gold.json?count=24`;
        const response = await axios.get(apiUrl);
        res.json(response.data);
    } catch (error) {
        console.error("Erro na rota /ouro/atual:", error);
        res.status(500).json({ error: "Erro ao buscar preço do ouro" });
    }
});

// Rota para histórico do ouro
app.get("/ouro/historico", async (req, res) => {
    try {
        const count = inteiroNoIntervalo(req.query.count, 168, 1, 720); // 7 dias por padrão, máx. 30 dias
        if (count === null) {
            return res.status(400).json({ error: "count deve ser um inteiro entre 1 e 720" });
        }
        const apiUrl = `${getApiBase()}/api/v2/stats/gold.json?count=${count}`;
        const response = await axios.get(apiUrl);
        res.json(response.data);
    } catch (error) {
        console.error("Erro na rota /ouro/historico:", error);
        res.status(500).json({ error: "Erro ao buscar histórico do ouro" });
    }
});

// ==================== HISTÓRICO DE PREÇOS ====================

// Rota para histórico de preço de um item
app.get("/historico/:itemId", async (req, res) => {
    try {
        const { itemId } = req.params;
        const cidade = req.query.cidade || "Caerleon";
        const escala = req.query.escala || "24"; // 1=hora, 6=6h, 24=dia
        if (!idValido(itemId)) {
            return res.status(400).json({ error: "ID de item inválido" });
        }
        if (!CIDADES_VALIDAS.includes(cidade)) {
            return res.status(400).json({ error: `Cidade inválida. Use: ${CIDADES_VALIDAS.join(", ")}` });
        }
        if (!ESCALAS_VALIDAS.includes(escala)) {
            return res.status(400).json({ error: "Escala deve ser 1, 6 ou 24" });
        }
        const apiUrl = `${getApiBase()}/api/v2/stats/charts/${itemId}.json?locations=${encodeURIComponent(cidade)}&time-scale=${escala}`;
        const response = await axios.get(apiUrl);
        res.json(response.data);
    } catch (error) {
        console.error("Erro na rota /historico:", error);
        res.status(500).json({ error: "Erro ao buscar histórico" });
    }
});

// ==================== DETECTOR DE ARBITRAGEM ====================

// Rota para encontrar oportunidades de arbitragem
app.get("/arbitragem/:termo", async (req, res) => {
    try {
        const termo = normalizarTexto(req.params.termo);
        const cidadesParam = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford";

        // Buscar itens que batem com o termo
        const itensMatch = items.filter(i => {
            const nome = i.LocalizedNames?.["PT-BR"];
            return nome && normalizarTexto(nome).includes(termo) && !i.UniqueName.includes("@");
        }).slice(0, 15);

        if (itensMatch.length === 0) {
            return res.json({ oportunidades: [] });
        }

        const ids = itensMatch.map(i => i.UniqueName).join(",");
        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${ids}.json?locations=${cidadesParam}&qualities=1`;
        const response = await axios.get(apiUrl);

        // Agrupar preços por item
        const precosPorItem = {};
        response.data.forEach(entrada => {
            if (!precosPorItem[entrada.item_id]) precosPorItem[entrada.item_id] = [];
            precosPorItem[entrada.item_id].push(entrada);
        });

        // Encontrar oportunidades: comprar na cidade mais barata, vender na mais cara
        const oportunidades = [];
        for (const [itemId, precos] of Object.entries(precosPorItem)) {
            const comPreco = precos.filter(p => p.sell_price_min > 0);
            if (comPreco.length < 2) continue;

            // Cidade mais barata pra comprar (menor sell_price_min)
            const maisBarato = comPreco.reduce((a, b) => a.sell_price_min < b.sell_price_min ? a : b);
            // Cidade mais cara pra vender (maior sell_price_min)
            const maisCaro = comPreco.reduce((a, b) => a.sell_price_min > b.sell_price_min ? a : b);

            if (maisBarato.city === maisCaro.city) continue;

            const lucro = maisCaro.sell_price_min - maisBarato.sell_price_min;
            const margem = ((lucro / maisBarato.sell_price_min) * 100).toFixed(2);

            if (lucro > 0) {
                oportunidades.push({
                    item: getNomePtBr(itemId),
                    item_id: itemId,
                    comprar_em: maisBarato.city,
                    preco_compra: maisBarato.sell_price_min,
                    vender_em: maisCaro.city,
                    preco_venda: maisCaro.sell_price_min,
                    lucro_unitario: lucro,
                    margem
                });
            }
        }

        // Ordenar por margem de lucro
        oportunidades.sort((a, b) => parseFloat(b.margem) - parseFloat(a.margem));
        res.json({ oportunidades });
    } catch (error) {
        console.error("Erro na rota /arbitragem:", error);
        res.status(500).json({ error: "Erro ao buscar arbitragem" });
    }
});

// ==================== COMPARADOR DE REFINO ====================

// Rota que compara lucro de refino de todos os tiers de uma categoria
app.get("/refino/comparar/:categoria", async (req, res) => {
    try {
        const { categoria } = req.params;
        const enc = inteiroNoIntervalo(req.query.enc, 0, 0, 4);
        if (enc === null) {
            return res.status(400).json({ error: "Encantamento deve ser entre 0 e 4" });
        }
        if (!temChave(cadeiasRefino, categoria)) {
            return res.status(400).json({ error: "Categoria inválida." });
        }
        const cadeia = cadeiasRefino[categoria];

        const cidades = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford";

        // Montar todos os IDs de T2 a T8 (refinado + bruto + refinado anterior)
        const todosIds = [];
        for (let t = 2; t <= 8; t++) {
            const encUsar = t >= 4 ? enc : 0;
            todosIds.push(montarIdEnc(`T${t}`, cadeia.refinado, encUsar));
            todosIds.push(montarIdEnc(`T${t}`, cadeia.bruto, encUsar));
        }
        const idsUnicos = [...new Set(todosIds)];

        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${idsUnicos.join(",")}.json?locations=${cidades}&qualities=1`;
        const response = await axios.get(apiUrl);

        const precos = {};
        response.data.forEach(entrada => {
            const chave = `${entrada.item_id}_${entrada.city}`;
            if (!precos[chave] || (entrada.sell_price_min > 0 && entrada.sell_price_min < (precos[chave].sell_price_min || Infinity))) {
                precos[chave] = entrada;
            }
        });

        const cidadesLista = ["Caerleon", "Bridgewatch", "Fort Sterling", "Lymhurst", "Martlock", "Thetford"];

        // Calcular lucro pra cada tier
        const resultados = [];
        for (let t = 2; t <= 8; t++) {
            const encUsar = t >= 4 ? enc : 0;
            const encAnterior = (t - 1) >= 4 ? enc : 0;
            const idRefinado = montarIdEnc(`T${t}`, cadeia.refinado, encUsar);
            const idBruto = montarIdEnc(`T${t}`, cadeia.bruto, encUsar);
            const idAnterior = t > 2 ? montarIdEnc(`T${t - 1}`, cadeia.refinado, encAnterior) : null;

            const porCidade = cidadesLista.map(cidade => {
                const pRefinado = precos[`${idRefinado}_${cidade}`]?.sell_price_min || 0;
                const pBruto = precos[`${idBruto}_${cidade}`]?.sell_price_min || 0;
                const pAnterior = idAnterior ? (precos[`${idAnterior}_${cidade}`]?.sell_price_min || 0) : 0;
                const custo = pBruto + pAnterior;
                const lucro = pRefinado - custo;
                const margem = custo > 0 ? ((lucro / custo) * 100).toFixed(2) : "0";
                return { cidade, preco_resultado: pRefinado, custo_total: custo, lucro, margem };
            });

            // Melhor cidade pra esse tier
            const melhor = [...porCidade].sort((a, b) => b.lucro - a.lucro)[0];

            const encLabel = encUsar > 0 ? `.${encUsar}` : '';
            resultados.push({
                tier: t,
                encantamento: encUsar,
                label: `T${t}${encLabel}`,
                item: getNomePtBr(idRefinado),
                item_id: idRefinado,
                melhor_cidade: melhor.cidade,
                melhor_lucro: melhor.lucro,
                melhor_margem: melhor.margem,
                cidades: porCidade
            });
        }

        res.json({ categoria, encantamento: enc, tiers: resultados });
    } catch (error) {
        console.error("Erro na rota /refino/comparar:", error);
        res.status(500).json({ error: "Erro ao comparar refino" });
    }
});

// ==================== CALCULADORA DE TRANSPORTE ====================

// Rota para calcular lucro de transporte de um item entre cidades
app.get("/transporte/:itemId", async (req, res) => {
    try {
        const { itemId } = req.params;
        const qtd = inteiroNoIntervalo(req.query.qtd, 1, 1, 9999);
        if (!idValido(itemId)) {
            return res.status(400).json({ error: "ID de item inválido" });
        }
        if (qtd === null) {
            return res.status(400).json({ error: "Quantidade deve ser entre 1 e 9999" });
        }
        const cidades = "Caerleon,Bridgewatch,Fort Sterling,Lymhurst,Martlock,Thetford";

        const apiUrl = `${getApiBase()}/api/v2/stats/prices/${itemId}.json?locations=${cidades}&qualities=1`;
        const response = await axios.get(apiUrl);

        // Pegar menor sell_price por cidade
        const precoPorCidade = {};
        response.data.forEach(entrada => {
            if (!precoPorCidade[entrada.city] || (entrada.sell_price_min > 0 && entrada.sell_price_min < precoPorCidade[entrada.city])) {
                if (entrada.sell_price_min > 0) {
                    precoPorCidade[entrada.city] = entrada.sell_price_min;
                }
            }
        });

        // Gerar todas as combinações de rotas
        const cidadesLista = Object.keys(precoPorCidade);
        const rotas = [];

        for (const origem of cidadesLista) {
            for (const destino of cidadesLista) {
                if (origem === destino) continue;
                const precoCompra = precoPorCidade[origem];
                const precoVenda = precoPorCidade[destino];
                const lucroUn = precoVenda - precoCompra;
                const lucroTotal = lucroUn * qtd;
                const margem = precoCompra > 0 ? ((lucroUn / precoCompra) * 100).toFixed(2) : "0";

                rotas.push({
                    origem,
                    destino,
                    preco_compra: precoCompra,
                    preco_venda: precoVenda,
                    lucro_unitario: lucroUn,
                    lucro_total: lucroTotal,
                    margem
                });
            }
        }

        rotas.sort((a, b) => b.lucro_total - a.lucro_total);

        res.json({
            item: getNomePtBr(itemId),
            item_id: itemId,
            quantidade: qtd,
            rotas
        });
    } catch (error) {
        console.error("Erro na rota /transporte:", error);
        res.status(500).json({ error: "Erro ao calcular transporte" });
    }
});

// Rota de saúde do servidor
app.get("/health", (req, res) => {
    res.json({ 
        status: "online",
        itemsCarregados: items.length,
        versao: "1.0.0"
    });
});

app.listen(PORT, () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
    console.log(`Rotas disponíveis:
  • GET /precos/:item - Busca preços de um item específico
  • GET /buscar-itens/:termo - Busca itens por similaridade
  • GET /todos-itens - Lista todos os itens disponíveis
  • GET /health - Verifica o status do servidor`);
});