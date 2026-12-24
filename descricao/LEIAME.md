# Prompt da descrição de imóveis (IA do ImobiBrasil)

`prompt-descricao.txt` é o prompt que a extensão **Quinto Descrição** cola sozinha
na janela "Descrição IA" do cadastro de imóveis do ImobiBrasil, para qualquer
corretor com login no CRM da Quinto Imóveis.

- Para mudar uma regra, edite só este arquivo. A Cloudflare publica em
  https://quinto-geo.pages.dev/descricao/prompt-descricao.txt e as extensões
  pegam a versão nova em até 10 minutos, sem reinstalar nada.
- Mantenha as duas primeiras linhas como estão. A extensão troca:
  - `{{LOGRADOURO}}` pelo campo Logradouro da ficha (sem número). Ficha sem
    rua: entra "DIGITE AQUI O NOME DA RUA", e o prompt manda deixar a rua de fora.
  - `{{IPTU}}` por MENSAL ou ANUAL, conforme o campo Periodicidade IPTU da ficha
    (em branco conta como ANUAL).
- Não coloque chaves, senhas nem dados de clientes aqui: o arquivo é público.

Atualizado em 23/12/2026: sem o FAQ; R$/m2 do próprio imóvel no lugar do Método Quinto; cada anúncio com palavras próprias; sem a contagem de caracteres no fim.
