// Quinto Descrição — função da Cloudflare (Pages Functions) — v1.3.0 (24/12/2026)
// v1.3.0: só a ficha vale. O texto antigo do anúncio não vai mais para a IA; o que a ficha não traz, o imóvel não tem,
//         e o texto não fala do assunto (nem que tem, nem que não tem).
// v1.2.0: revisão. Uma segunda leitura compara cada frase com a ficha e tira o que foi inventado, repetido ou vazio.
// v1.1.0: tamanho do texto (curto, medio, longo; padrão longo) e conferência do texto antes de devolver
//         (rua, preço, CRECI, fecho, tamanho). Se faltar algo, pede uma segunda versão à IA.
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

// Tamanho do texto, em caracteres. O ImobiBrasil tem as mesmas três opções; o padrão da Quinto é o longo.
const TAMANHOS = {
  curto: { min: 600, max: 1200, texto: "CURTO, entre 800 e 1.100 caracteres. Junte os itens 2 e 3 num parágrafo só e use só os atributos mais fortes do imóvel." },
  medio: { min: 900, max: 1650, texto: "MÉDIO, entre 1.100 e 1.600 caracteres." },
  longo: { min: 1100, max: 2600, texto: "LONGO, de até 2.300 caracteres. Use todos os dados da ficha, e não mais adjetivos: um parágrafo para os ambientes e a planta, um para o prédio, o lazer e a segurança, um para a localização e o que a ficha diz que há por perto, e um para documentação, financiamento e FGTS, quando a ficha trouxer esses dados. O tamanho depende dos dados: com poucos dados, o texto certo fica entre 1.300 e 1.700 caracteres. Nunca complete com frase vazia." },
};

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

// Segunda leitura: compara o rascunho com a ficha, frase por frase.
const REVISOR = `Você é o revisor dos anúncios da Quinto Imóveis. Você recebe a FICHA de um imóvel e o RASCUNHO do anúncio. Devolva o anúncio corrigido.

O QUE FAZ ESTE ANÚNCIO VENDER, E TEM DE CONTINUAR
- O segundo parágrafo fala com o leitor (você, sua família) e liga o melhor atributo do imóvel a um ganho real: conforto, praticidade, segurança.
- Uma cena curta da rotina faz o leitor se imaginar morando ali, num momento do dia que combine com os atributos deste imóvel.
- Os dados mais fortes vêm com o que mudam na vida de quem mora. Os outros podem ser só ditos, juntos, numa frase.
- Cada anúncio é único: escreva os ganhos e a cena com palavras próprias deste imóvel, que não serviriam para o vizinho. Nada destas instruções é modelo de frase.
Seu trabalho é corrigir, e não enxugar: não transforme o texto numa lista de dados. O texto final tem tamanho parecido com o do rascunho.

LEIA FRASE POR FRASE E CORRIJA
1. INVENTADO: fato que não está na ficha sai ou é trocado por um que está. O que a ficha não traz (vaga, suíte, varanda, lazer etc.), o imóvel não tem: não toque no assunto, nem para dizer que não tem. Exemplos de invenção: um ambiente ligado a outro, amplo, silencioso, reformado, vista, distância. O ganho óbvio de um dado (luz, frescor, segurança, praticidade, outro uso para um cômodo) não é invenção.
2. VAZIO: frase sem dado do imóvel e sem ganho real para quem mora é trocada por uma que tenha os dois; se não houver dado, sai. Exemplos de frase vazia: "Os quartos oferecem os espaços de descanso previstos na planta", "Esses itens atendem à chegada e à saída dos moradores", "Esses dados permitem analisar a compra", "O andar alto completa a configuração".
3. REPETIDO: cada dado é contado uma vez, no lugar em que rende mais. Podem voltar: o preço, o bairro, a cidade e, na frase final, o principal diferencial. Sol e incidência de sol são o mesmo dado. A lista de cômodos aparece uma vez.
4. PORTUGUÊS: gramática, vírgulas, concordância e regência certas, com frases que um corretor falaria a um cliente. Nome de ambiente vem completo: área de estar, e não estar. Toda frase tem verbo principal e faz sentido na vida real (ninguém organiza o dia na área de serviço). A penúltima frase fala do melhor do imóvel, sem falar em visita, porque a última já convida.
5. NÚMEROS: iguais aos da ficha.

MANTENHA
- a ordem dos assuntos e os parágrafos de 2 a 3 frases, separados por linha em branco;
- a primeira frase com tipo, quartos, área, bairro, cidade e preço;
- o nome da rua, uma vez, se estiver no rascunho;
- preço, IPTU, condomínio e a soma mensal, quando houver;
- esta frase inteira, igual à do rascunho: Corretor Antônio Quinto | CRECI-RJ 040171, mais de 18 anos no mercado imobiliário de Niterói, [bairro], [cidade], RJ.
- a oferta de enviar sem custo o comparativo de preço por m2;
- o final: Agende sua visita agora mesmo.
Não cite o nome do condomínio ou do edifício, número do prédio, bloco nem CEP. Não use perguntas, emoji, asterisco, travessão nem aspas curvas. Nunca mencione a ficha, o rascunho ou a revisão.
Responda só com o texto final.`;

const simples = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Itens que só podem aparecer no texto se estiverem na ficha.
const ITENS = [
  ["vaga de garagem", /\b(vagas?|garage(m|ns)|estacionamento)\b/], ["suíte", /\bsuites?\b/], ["varanda", /\b(varand\w*|sacadas?)\b/],
  ["vista", /\bvistas? (para|do|da|livre|mar|panoram)/], ["piscina", /\bpiscinas?\b/], ["academia", /\b(academia|fitness)\b/],
  ["churrasqueira", /\bchurrasqueiras?\b/], ["salão de festas", /\bsalao de festas\b/], ["playground", /\b(playground|brinquedoteca|parquinho)\b/],
  ["sauna", /\bsaunas?\b/], ["elevador", /\belevador(es)?\b/], ["portaria", /\b(portaria|porteiro)\b/], ["lavabo", /\blavabos?\b/],
  ["closet", /\bclosets?\b/], ["dependência", /\bdependencias?\b/], ["terraço", /\bterracos?\b/], ["FGTS", /\bfgts\b/], ["financiamento", /\bfinancia\w*\b/],
  ["permuta", /\bpermuta\b/], ["reforma", /\breformad[oa]s?\b/], ["quintal", /\bquintal\b/], ["armários", /\barmarios?\b/],
];

// Dados que apareceram em mais de um parágrafo: vão como aviso para a revisão.
const UMA_VEZ = [["cozinha", /\bcozinha\b/], ["área de serviço", /\barea de servico\b/], ["dependência completa", /\bdependencia completa\b/], ["banheiro", /\bbanheiros?\b/],
  ["elevador", /\belevador(es)?\b/], ["portaria", /\bportaria\b/], ["documentação", /\bdocumentacao\b/], ["financiamento", /\bfinanciamento\b/], ["varanda", /\bvarand\w*\b/], ["mobília", /\bmobiliad[oa]\b/]];
function repetidos(texto) {
  const ps = texto.split(/\n\s*\n/).slice(0, -1).map(simples);
  const r = UMA_VEZ.filter(([, re]) => ps.filter((x) => re.test(x)).length > 1).map(([n]) => n);
  return r.length ? ["contar uma vez só, num parágrafo só: " + r.join(", ")] : [];
}
// Pequenos consertos certos de português.
const consertar = (t) => t
  .replace(/,\s+((?:uma|duas|três|quatro|cinco|seis|\d+)\s+(?:quadras?|metros|minutos)\b)/gi, ", a $1")
  .replace(/\b(organizar|separar|dividir|montar)\s+(?:o\s+)?estar\s+e\s+(?:as\s+|o\s+)?(refeições|jantar)(?:\s+em\s+(?:áreas|ambientes|espaços)\s+(?:distint|diferent|separad)[a-zõ]+)?(?=[\s,.;])/gi, (m, v, x) => (/^[A-Z]/.test(v) ? "Separar" : "separar") + " a área de estar da área de " + x.toLowerCase())
  .replace(/\bCampo São Bento\b/g, "Campo de São Bento");

// Confere o texto e devolve a lista do que está faltando (vazia = tudo certo).
function conferir(texto, rua, campos, tam) {
  const faltas = [], t = simples(texto);
  if (rua !== SEM_RUA) {
    const nome = simples(rua).replace(/^(rua|r|avenida|av|travessa|tv|estrada|estr|alameda|al|praca|rodovia|largo)\s+/, "");
    if (nome && !t.includes(nome)) faltas.push("o nome da rua (" + rua + "), uma vez, na frase da localização");
  }
  const preco = String(campos["Preço de venda"] || "").replace(/[^\d,]/g, "").replace(/,00$/, "");
  if (preco && !texto.replace(/[^\d,]/g, "").includes(preco)) faltas.push("o preço de venda (" + campos["Preço de venda"] + ")");
  if (!/Corretor Ant[ôo]nio Quinto \| CRECI-RJ 040171, mais de 18 anos no mercado/.test(texto)) faltas.push("a frase inteira: Corretor Antônio Quinto | CRECI-RJ 040171, mais de 18 anos no mercado imobiliário de Niterói, " + (campos["Bairro"] || "") + ", " + (campos["Cidade"] || "Niterói") + ", RJ.");
  if (!/\b(voce|sua familia|seus?|suas?)\b/.test(simples(texto.split(/\n\s*\n/).slice(1, 4).join(" ")))) faltas.push("falar com o leitor (você, sua família) no segundo parágrafo e trazer uma cena da rotina");
  if (!/Agende sua visita agora mesmo\.?\s*$/i.test(texto)) faltas.push("o final Agende sua visita agora mesmo.");
  if (/\bficha\b|\bcadastr|conforme (as )?informa|\binformad[oa]s?\b/i.test(texto)) faltas.push("falar só do imóvel: o texto citou a ficha ou o cadastro");
  const f = simples(Object.entries(campos).map(([k, v]) => k + " " + v).join(" "));
  const foraDaFicha = ITENS.filter(([, re]) => re.test(t) && !re.test(f)).map(([n]) => n);
  if (foraDaFicha.length) faltas.push("tirar do texto o que a ficha não traz: " + foraDaFicha.join(", ") + " (não diga que tem nem que não tem)");
  if (/\?/.test(texto) && (texto.match(/\?/g) || []).length >= 2) faltas.push("tirar as perguntas do texto");
  if (texto.length < tam.min) faltas.push("mais dados da ficha: o texto ficou curto demais (" + texto.length + " caracteres); ligue mais dados a ganhos reais para quem mora");
  if (texto.length > tam.max) faltas.push("concisão: o texto ficou longo demais (" + texto.length + " caracteres)");
  return faltas;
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
    if (/^texto atual/i.test(kk)) continue; // só a ficha vale, nunca o anúncio antigo
    if (/^novo ou usado$/i.test(kk) && /^usado$/i.test(vv)) continue; // não ajuda o anúncio
    if (kk && vv) campos[kk] = vv.replace(/\b0?\d+ \((uma?|duas|dois|três|quatro|cinco)\)/gi, "$1");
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
  const tamanho = TAMANHOS[e.tamanho] ? e.tamanho : "longo";
  const tam = TAMANHOS[tamanho];
  const instrucoes = prompt.replace(/\{\{LOGRADOURO\}\}/g, rua).replace(/\{\{IPTU\}\}/g, iptu)
    + "\n\nTAMANHO\nEscreva um texto " + tam.texto
    + "\nCada dado do imóvel aparece uma vez só (sol, ventilação, elevador, bairros e pontos próximos também); só o principal diferencial pode voltar na frase final. Antes de escrever, divida os dados entre os parágrafos: a abertura e a cena usam no máximo dois ou três atributos, e os parágrafos seguintes trazem só os que ainda não apareceram. Se o Ponto de Referência e as características citarem o mesmo lugar, cite o lugar uma vez."
    + "\nToda frase traz um dado do imóvel. Não escreva frase que sirva para qualquer imóvel, como dizer que uma informação facilita a compra."
    + "\nSiga só a ficha. O que ela não traz (vaga, suíte, varanda, lazer etc.), o imóvel não tem: não toque no assunto, nem para dizer que não tem."
    + "\nO leitor não conhece a ficha: nunca escreva ficha, cadastro, informado nem conforme as informações."
    + (rua !== SEM_RUA ? "\nO nome da rua (" + rua + ") tem de aparecer uma vez no texto, na frase da localização." : "")
    + "\n\nResponda só com o texto do anúncio, pronto para publicar: sem título, sem comentários e sem nada antes ou depois.";
  const ficha = "FICHA DE CADASTRO DESTE IMÓVEL (código " + limpar(e.codigo, 20) + "):\n"
    + Object.entries(campos).map(([k, v]) => k + ": " + v).join("\n");

  // O Chrome encerra pedidos de extensão que passam de 30 segundos: tudo tem de caber em 26.
  const fim = Date.now() + 26000;
  const sobra = () => fim - Date.now();
  const pedir = async (instrucao, entrada) => {
    let r;
    try { r = await fetch("https://api.openai.com/v1/responses", {
      signal: AbortSignal.timeout(Math.max(1000, sobra())),
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.OPENAI_API_KEY },
      body: JSON.stringify({ model: env.MODELO || MODELO_PADRAO, store: false, instructions: instrucao, input: entrada, max_output_tokens: 5000 }),
    }); } catch { return { erro: "ia_tempo" }; }
    const dados = await r.json().catch(() => null);
    if (!r.ok) return { erro: "ia_" + r.status };
    let texto = "";
    for (const item of (dados && dados.output) || []) {
      if (item.type === "message") for (const p of item.content || []) if (p.type === "output_text" && p.text) texto += p.text;
    }
    texto = texto.replace(/\*+/g, "").replace(/\s[—–]\s/g, ", ").replace(/[“”]/g, '"').replace(/\n{3,}/g, "\n\n").trim();
    texto = consertar(texto);
    return texto.length < 200 ? { erro: "texto_curto" } : { texto };
  };

  const rascunho = await pedir(instrucoes, ficha);
  if (rascunho.erro) return resposta({ ok: false, erro: rascunho.erro }, 502, origem);
  // revisão; se ela falhar, vale o rascunho
  const revisar = (texto, faltas) => pedir(REVISOR, ficha
    + "\nPeríodo do IPTU: " + iptu + (rua !== SEM_RUA ? "\nRua: " + rua : "")
    + "\n\nTAMANHO MÁXIMO: " + tam.max + " caracteres."
    + (faltas && faltas.length ? "\n\nNA REVISÃO ANTERIOR FALTOU (acrescente ou corrija): " + faltas.join("; ") + "." : "")
    + "\n\nRASCUNHO:\n" + texto);
  let melhor = rascunho, faltas = conferir(rascunho.texto, rua, campos, tam);
  const rev = sobra() > 5000 ? await revisar(rascunho.texto, [...faltas, ...repetidos(rascunho.texto)]) : { erro: "sem_tempo" };
  if (!rev.erro) { melhor = rev; faltas = conferir(rev.texto, rua, campos, tam); }
  if (faltas.length && sobra() > 11000) {
    const outra = await revisar(melhor.texto, faltas);
    if (!outra.erro) {
      const f2 = conferir(outra.texto, rua, campos, tam);
      if (f2.length <= faltas.length) { melhor = outra; faltas = f2; }
    }
  }
  return resposta({ ok: true, texto: melhor.texto, tamanho, caracteres: melhor.texto.length, faltas, modelo: env.MODELO || MODELO_PADRAO }, 200, origem);
}
