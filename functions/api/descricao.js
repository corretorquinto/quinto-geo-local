// Quinto Descrição — função da Cloudflare (Pages Functions) — v1.0.0 (23/12/2026)
// Recebe os dados da ficha de UM imóvel (enviados pela extensão Quinto Descrição, no Chrome do
// Antônio) e devolve a descrição no padrão da Quinto, usando o prompt publicado em
// /descricao/prompt-descricao.txt.
//
// Segredos e variáveis (Cloudflare > Workers e Pages > quinto-geo > Configurações > Variáveis e segredos):
//   OPENAI_API_KEY  (segredo, obrigatório) — chave do projeto "Quinto Descrição" na OpenAI
//   MODELO          (texto, opcional)      — padrão gpt-5.6-luna
//
// Segurança:
//   - A chave fica só aqui, como segredo. Nunca vai para o navegador nem para o código.
//   - Só aceita pedidos da extensão Quinto Descrição (identificador fixo abaixo) e das páginas
//     do próprio quinto-geo.pages.dev (para testes).
//   - Não guarda nada: a ficha entra, o texto sai. Pedidos à OpenAI com store: false.
//   - Limite de tamanho por pedido e de pedidos por minuto.

const EXTENSAO = "chrome-extension://nemehicdjmhlpdehnlbglbmgooomaill";
// Testes do próprio site (só páginas publicadas em quinto-geo.pages.dev, que são do Antônio).
const ORIGENS = [EXTENSAO, "https://quinto-geo.pages.dev"];
const MODELO_PADRAO = "gpt-5.6-luna";
const LIMITE_CORPO = 24 * 1024;
const POR_MINUTO = 20;
const SEM_RUA = "DIGITE AQUI O NOME DA RUA";

let janela = { inicio: 0, total: 0 };

function cabecalhos(origem) {
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(origem) ? origem : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  };
}
const resposta = (obj, status, origem) => new Response(JSON.stringify(obj), { status, headers: cabecalhos(origem) });

function limpar(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 600);
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cabecalhos(request.headers.get("Origin")) });
}

export async function onRequestPost({ request, env }) {
  const origem = request.headers.get("Origin") || "";
  if (!ORIGENS.includes(origem)) return resposta({ ok: false, erro: "origem_nao_autorizada" }, 403, origem);
  if (!env.OPENAI_API_KEY) return resposta({ ok: false, erro: "sem_chave" }, 503, origem);

  const agora = Date.now();
  if (agora - janela.inicio > 60000) janela = { inicio: agora, total: 0 };
  if (++janela.total > POR_MINUTO) return resposta({ ok: false, erro: "muitos_pedidos" }, 429, origem);

  const bruto = await request.text();
  if (bruto.length > LIMITE_CORPO) return resposta({ ok: false, erro: "pedido_grande" }, 413, origem);
  let e;
  try { e = JSON.parse(bruto); } catch { return resposta({ ok: false, erro: "json_invalido" }, 400, origem); }

  // Campos da ficha: { "Rótulo": "valor", ... } — só texto curto, sem nada vazio.
  const campos = {};
  for (const [k, v] of Object.entries((e && e.campos) || {}).slice(0, 150)) {
    const kk = limpar(k, 60), vv = limpar(v, 900);
    if (kk && vv) campos[kk] = vv;
  }
  if (Object.keys(campos).length < 3) return resposta({ ok: false, erro: "ficha_vazia" }, 400, origem);

  // Prompt publicado no GitHub (mesmo endereço que a extensão usa).
  let prompt;
  try {
    const r = await fetch(new URL("/descricao/prompt-descricao.txt", request.url), { cf: { cacheTtl: 300 } });
    prompt = r.ok ? (await r.text()).replace(/\r\n/g, "\n") : "";
  } catch { prompt = ""; }
  if (!prompt.includes("{{LOGRADOURO}}")) return resposta({ ok: false, erro: "prompt_indisponivel" }, 502, origem);

  const rua = limpar(e.logradouro, 120) || SEM_RUA;
  const iptu = /mensal/i.test(String(e.iptu || "")) ? "MENSAL" : "ANUAL";
  const instrucoes = prompt.replace(/\{\{LOGRADOURO\}\}/g, rua).replace(/\{\{IPTU\}\}/g, iptu)
    + "\n\nResponda só com o texto do anúncio, pronto para publicar: sem título, sem comentários e sem nada antes ou depois.";
  const ficha = "FICHA DE CADASTRO DESTE IMÓVEL (código " + limpar(e.codigo, 20) + "):\n"
    + Object.entries(campos).map(([k, v]) => k + ": " + v).join("\n");

  const r = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
    body: JSON.stringify({ model: env.MODELO || MODELO_PADRAO, store: false, instructions: instrucoes, input: ficha, max_output_tokens: 2500 }),
  });
  const dados = await r.json().catch(() => null);
  if (!r.ok) return resposta({ ok: false, erro: "ia_" + r.status }, 502, origem);
  let texto = "";
  for (const item of (dados && dados.output) || []) {
    if (item.type === "message") for (const p of item.content || []) if (p.type === "output_text" && p.text) texto += p.text;
  }
  texto = texto.replace(/\*+/g, "").replace(/\s[—–]\s/g, ", ").replace(/[“”]/g, '"').replace(/\n{3,}/g, "\n\n").trim();
  if (texto.length < 200) return resposta({ ok: false, erro: "texto_curto" }, 502, origem);
  return resposta({ ok: true, texto, modelo: env.MODELO || MODELO_PADRAO }, 200, origem);
}
