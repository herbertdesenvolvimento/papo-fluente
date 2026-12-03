# Papo Fluente

App web de código aberto para treinar **conversação** em inglês com uma tutora de IA, por voz. Você escolhe o nível e o assunto e fala; a tutora responde falando, explica o erro em português, pede para você repetir a frase certa em voz alta e segue a conversa. Digitar é só uma alternativa.

- Interface em português brasileiro, responsiva (celular, tablet e computador) e instalável como PWA.
- Tutora **Gentil** (padrão) ou **Desbocada** (opcional, 18+).
- Funciona **sem chave de IA** em modo demonstração local.
- **Login opcional** (Google, Microsoft ou e-mail + senha, via Supabase gratuito): cada pessoa tem o próprio perfil, foto, personalização, conversas e progresso, iguais em qualquer aparelho. Sem login configurado, tudo fica só no navegador.
- Perfil com nome e foto, meta diária, tema claro/escuro, cores e tamanho do texto.
- Sem pagamentos e sem rastreadores.

## Sumário

1. [Rodar localmente](#rodar-localmente)
2. [Publicar on-line de graça](#publicar-on-line-de-graça)
3. [O que funciona sem chave de IA](#o-que-funciona-sem-chave-de-ia)
4. [Configurar um provedor de IA](#configurar-um-provedor-de-ia)
5. [Login e dados por conta](#login-e-dados-por-conta)
   - [Planos, cupons e Painel do Administrador](#planos-cupons-e-painel-do-administrador)
6. [As duas personalidades](#as-duas-personalidades)
7. [Conversa por voz](#conversa-por-voz)
8. [Privacidade e segurança](#privacidade-e-segurança)
9. [Estrutura do projeto](#estrutura-do-projeto)
10. [Limitações conhecidas](#limitações-conhecidas)
11. [Decisões tomadas](#decisões-tomadas)

## Rodar localmente

Requisito: [Node.js](https://nodejs.org) 18.18 ou mais recente. O projeto **não tem dependências**, então não precisa de `npm install`.

```powershell
node server.js
```

Abra <http://localhost:3000>. Sem configurar nada, o app abre em modo demonstração.

Para usar uma IA, copie `.env.example` para `.env`, preencha as variáveis e reinicie:

```powershell
Copy-Item .env.example .env
```

Outros comandos:

```powershell
npm run dev    # reinicia sozinho ao salvar arquivos
npm test       # testes de validação, correções e modo demonstração
```

## Publicar on-line de graça

O app foi preparado para duas hospedagens com plano gratuito. As duas pedem que o código esteja num repositório do GitHub (gratuito).

### 1. Coloque o código no GitHub (sem precisar instalar o Git)

1. Crie uma conta em <https://github.com> (se ainda não tiver).
2. Clique em **New repository**, dê um nome (ex.: `papo-fluente`) e crie. Pode ser público ou privado.
3. Na página do repositório vazio, clique em **uploading an existing file**.
4. Arraste **todo o conteúdo** desta pasta (as pastas `api`, `lib`, `personas`, `public`, `tests` e os arquivos soltos, incluindo `.env.example` e `.gitignore`). **Nunca envie um arquivo `.env` com a sua chave.**
5. Clique em **Commit changes**.

### 2a. Vercel (recomendado: não "dorme", abre rápido)

1. Entre em <https://vercel.com> com a conta do GitHub (plano **Hobby**, gratuito para uso pessoal).
2. **Add New → Project**, escolha o repositório `papo-fluente` e clique em **Import**.
3. Em *Framework Preset* deixe **Other**. Não precisa de comando de build.
4. (Opcional) Em **Environment Variables**, adicione `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` e, recomendado, `APP_ACCESS_CODE`.
5. Clique em **Deploy**. Em ~1 minuto você recebe um endereço `https://papo-fluente-xxxx.vercel.app`.

Na Vercel, os arquivos de `public/` são servidos como site e `api/chat.js` e `api/config.js` viram funções do servidor. O `vercel.json` aplica os cabeçalhos de segurança.

### 2b. Render (alternativa)

1. Entre em <https://render.com> com a conta do GitHub.
2. **New → Blueprint**, escolha o repositório; o `render.yaml` já configura tudo (plano Free, `node server.js`).
3. Preencha as variáveis de ambiente pedidas (pode deixar em branco para o modo demonstração).

No plano gratuito do Render o serviço "dorme" depois de uns 15 minutos sem uso e a primeira visita seguinte leva cerca de 1 minuto.

### Depois de publicar

- Abra o endereço no celular e use **Adicionar à tela inicial / Instalar app**.
- Se configurou IA, defina `APP_ACCESS_CODE` e digite o mesmo código em **Ajustes → Inteligência artificial** em cada aparelho. Sem isso, qualquer pessoa com o link pode gastar a sua cota.
- Opcional: `ALLOWED_ORIGINS=https://seu-endereco.vercel.app`.
- Para atualizar, envie os arquivos alterados ao GitHub; a hospedagem republica sozinha. Ao mudar arquivos de `public/`, altere `VERSION` em `public/sw.js` para os aparelhos pegarem a versão nova.

## O que funciona sem chave de IA

Tudo, exceto respostas geradas por modelo:

- Escolha de nível, temas prontos e tema livre, troca de tutora, histórico, progresso, exportação e exclusão de dados, voz e instalação como PWA.
- **Modo demonstração local**: um conjunto de regras no navegador identifica erros comuns de quem fala português (ex.: *I have 20 years*, *she like*, *didn't went*, *depends of*, *assist a movie*, *people is*, *i* minúsculo) e continua a conversa com perguntas prontas por tema e nível.
- Toda resposta desse modo aparece com a etiqueta **"Demonstração (sem IA)"** e há um aviso fixo no chat. Nada é enviado a serviços externos.
- O modo demonstração também é usado automaticamente quando o servidor não está acessível (offline ou hospedagem só estática).

## Configurar um provedor de IA

O servidor conversa com qualquer API compatível com o endpoint `POST /chat/completions` da OpenAI.

| Variável | Para que serve |
| --- | --- |
| `AI_BASE_URL` | URL base da API (sem `/chat/completions`) |
| `AI_API_KEY` | Chave secreta. Fica só no servidor |
| `AI_MODEL` | Nome do modelo |
| `AI_JSON_MODE` | `true` (padrão) pede resposta em JSON; se o provedor recusar, o servidor tenta sem |
| `AI_TIMEOUT_MS` | Tempo máximo de espera (padrão 30000) |
| `AI_REASONING_EFFORT` | `low`, `medium` ou `high`, para modelos que raciocinam antes de responder (ex.: gpt-oss). Use `low` para conversa fluida |
| `AI_MAX_TOKENS` | Limite da resposta, incluindo o raciocínio (padrão 1500) |
| `APP_ACCESS_CODE` | Código exigido para usar a IA (recomendado ao publicar) |
| `ALLOWED_ORIGINS` | Origens permitidas, separadas por vírgula |
| `RATE_LIMIT_PER_MINUTE` | Mensagens por minuto por IP (padrão 12) |

Exemplos (confira os nomes de modelos atuais na documentação de cada provedor):

| Provedor | `AI_BASE_URL` | Observação |
| --- | --- | --- |
| Groq | `https://api.groq.com/openai/v1` | Plano gratuito com limites. Configuração testada: `AI_MODEL=openai/gpt-oss-120b` e `AI_REASONING_EFFORT=low` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | Tem plano gratuito; leia os termos de uso de dados |
| OpenRouter | `https://openrouter.ai/api/v1` | Alguns modelos gratuitos |
| OpenAI | `https://api.openai.com/v1` | Pago |
| Ollama (local) | `http://localhost:11434/v1` | Roda no seu computador, sem chave |

Para trocar de provedor basta mudar as variáveis. Para um provedor com formato diferente, crie um arquivo em `lib/providers/` que exporte `complete({ system, messages })` e registre-o em `lib/providers/index.js` (selecionado por `AI_PROVIDER`). A interface não muda.

Erros de rede, tempo esgotado, limite do provedor e respostas fora do formato aparecem no chat com mensagem clara e botão **Tentar de novo**; a conversa já exibida não se perde. Também há o botão **Responder em modo demonstração**.

## Login e dados por conta

Com o Supabase configurado, o app abre numa tela de login e cada conta guarda seus próprios dados (perfil, foto, ajustes, conversas e progresso). Sem ele, o app funciona como antes, com tudo no navegador.

1. Crie um projeto gratuito em [supabase.com](https://supabase.com).
2. Em **SQL Editor → New query**, cole o conteúdo de `supabase/schema.sql` e clique em **Run**. Isso cria a tabela `user_data` com regras (RLS) para cada pessoa só ver os próprios dados.
3. Em **Authentication → URL Configuration**, coloque o endereço do app em **Site URL** (ex.: `https://seu-app.vercel.app`) e também em **Redirect URLs**.
4. Em **Authentication → Sign In / Providers**:
   - **Email**: já vem ligado. Com "Confirm email" ligado, a pessoa recebe um link para confirmar a conta (o e-mail gratuito do Supabase tem limite baixo por hora; para muitos cadastros, configure um SMTP próprio).
   - **Google**: crie um "ID do cliente OAuth" (tipo *Aplicativo da Web*) no [Google Cloud Console](https://console.cloud.google.com/apis/credentials), com a URL de callback que o Supabase mostra, e cole o Client ID e o Secret no Supabase.
   - **Facebook**: crie um app em [developers.facebook.com](https://developers.facebook.com/apps) com o caso de uso *Autenticação e solicitação de dados dos usuários com o Login do Facebook*, peça a permissão `email`, cadastre a URL de callback do Supabase em *URIs de redirecionamento do OAuth válidos*, preencha política de privacidade (`/privacidade.html`), termos (`/termos.html`) e exclusão de dados (`/exclusao-de-dados.html`), publique o app e cole o ID e a Chave secreta no Supabase. (O Instagram não tem login próprio para apps; quem usa Instagram entra pelo Facebook.)
   - **Azure (Microsoft)**: registre um app em [portal.azure.com](https://portal.azure.com) → *Registros de aplicativo*, com a URL de callback do Supabase, contas pessoais e corporativas, crie um segredo e cole no Supabase.
5. Na hospedagem (Vercel → Settings → Environment Variables), defina `SUPABASE_URL` e `SUPABASE_ANON_KEY` (em **Project Settings → API**). Para permitir que a pessoa apague a própria conta, defina também `SUPABASE_SERVICE_ROLE_KEY` (secreta). Os botões de login seguem os provedores ligados no Supabase (**Authentication → Sign In / Providers**); `AUTH_PROVIDERS` só vale se o app não conseguir consultar o Supabase. Publique de novo.

Como funciona: o navegador fala direto com o Supabase para entrar e para salvar os dados (a chave *anon* é pública; quem protege os dados são as regras do banco). O app guarda uma cópia local por conta, envia as mudanças para a nuvem alguns segundos depois e, ao entrar em outro aparelho, baixa a versão mais recente. Sem internet, continua funcionando com a cópia local e sincroniza quando a conexão volta. Na primeira entrada, conversas que já estavam no aparelho (de antes do login) passam para a conta. Ao sair, a cópia local daquela conta é apagada do aparelho. O servidor confere o login antes de cada mensagem para a IA, e o limite de mensagens passa a valer por conta.

Login com Apple e por telefone não estão incluídos: a Apple exige o programa pago de desenvolvedor (US$ 99/ano) e o login por telefone exige um serviço de SMS pago.

## Planos, cupons e Painel do Administrador

Com o Supabase e a `SUPABASE_SERVICE_ROLE_KEY` configurados, o app tem:

- **Página inicial** para visitantes: apresentação, como funciona, planos, dúvidas, redes sociais e o cartão de login/cadastro.
- **Planos**: *Basic* (grátis: 15 mensagens por dia, só a tutora Gentil, relatório resumido), *Premium* (R$ 29,90/mês ou R$ 97/ano: uso justo, as duas tutoras, relatório completo) e *Enterprise* (sob medida, por formulário de contato). O servidor confere o plano a cada mensagem; o limite diário segue o horário de Brasília. Plano vencido volta para o Basic.
- **Cupons de desconto** para o Premium (porcentagem ou valor fixo, mensal e/ou anual, validade e limite de usos).
- **Painel do Administrador** em `/admin.html`: visão geral (contas, alunos ativos, mensagens por dia, erros e custo estimado da IA), usuários (só dados de cadastro e números de uso — conversas, fotos e metas nunca aparecem), mudar o plano de alguém, planos e preços, cupons, vozes padrão, personalização (cor padrão, aviso no topo, textos da página inicial, e-mail de suporte, redes sociais), contatos Enterprise e administradores.

O pagamento online ainda não está ligado: o botão "Assinar" aparece como "em breve" e o administrador ativa o Premium manualmente na aba **Usuários**.

Para ativar:

1. Rode de novo o `supabase/schema.sql` no **SQL Editor** (ele só cria o que falta).
2. Numa nova consulta, cadastre o primeiro administrador (troque pelo seu e-mail de login):
   `insert into public.admins (email) values ('seu-email@exemplo.com') on conflict do nothing;`
   Outra opção: a variável `ADMIN_EMAILS` na hospedagem (e-mails separados por vírgula).
3. Entre no app com esse e-mail e abra **Perfil → Seu plano → Painel do Administrador**.

## As duas personalidades

As instruções ficam em arquivos próprios, fáceis de revisar:

- `personas/shared.js`: **regras de ensino comuns** (o que corrigir, o que não corrigir, formato da resposta). As duas tutoras seguem exatamente os mesmos critérios.
- `personas/gentil.js`: tom paciente, encorajador e claro. **É o padrão.**
- `personas/desbocada.js`: tom direto, sarcástico e irreverente, com palavrões em português. Zoa a frase ou o erro, nunca a pessoa, e tem limites explícitos: sem ofensas discriminatórias, ameaças, conteúdo sexual ou humilhação sobre identidade, aparência, capacidade ou situação pessoal. Se a pessoa parecer chateada, volta a ser gentil.

Como a Desbocada funciona no app:

- Vem **desligada**. Ao escolher, aparece um aviso de linguagem adulta e é preciso marcar *"Confirmo que tenho 18 anos ou mais"*.
- A troca pode ser feita na tela de escolha, durante a conversa (no topo do chat) e em **Ajustes**. Em Ajustes também dá para desativar e esquecer a confirmação de idade.
- O servidor recusa pedidos da Desbocada sem a confirmação.
- No modo demonstração, as duas tutoras usam as mesmas regras de correção, só com textos em tons diferentes (`public/js/demo.js`).

## Conversa por voz

A voz é o modo principal. Tudo usa a Web Speech API do próprio navegador, sem serviços pagos.

Como funciona uma rodada:

1. A tutora abre a conversa **falando** (em inglês).
2. Você toca no **botão grande do microfone** e fala. O navegador só pede acesso ao microfone nesse primeiro toque. Ao terminar de falar, a mensagem é enviada sozinha (ou toque de novo para encerrar).
3. A tutora responde **em áudio**: lê o comentário e a explicação do erro em **português** (voz pt-BR) e a frase corrigida em **inglês** (voz en-US).
4. Se houve erro, ela pede para você **repetir a frase corrigida em voz alta**. O app compara o que você disse com a frase certa (aceita contrações e ignora pontuação): se acertou, ela comemora; se não, repete a frase devagar e dá outra chance; depois de duas tentativas, segue a conversa. Há o botão *Pular repetição*.
5. Ela continua o assunto com uma nova pergunta e, com a **conversa contínua** ligada (padrão), o microfone abre sozinho para a sua resposta. Se você ficar em silêncio, ela para e espera um toque.

Controles na barra de voz: microfone (falar / parar / interromper a tutora), *Ouvir de novo* e o teclado para alternar para texto. As repetições ficam só no navegador e não são enviadas à IA. A tela de progresso mostra quantas falas foram por voz e quantas repetições você acertou.

Em **Ajustes → Voz**: conversar por voz ou teclado, conversa contínua, pedido de repetição, leitura das explicações em português, voz em inglês e velocidade.

Compatibilidade: o reconhecimento de fala funciona no **Chrome** (Android e computador), **Edge** e **Safari** (iPhone/iPad e Mac). O Firefox não oferece reconhecimento de fala: nele o app abre no modo teclado e a tutora ainda fala as respostas. No Chrome e no Safari o áudio da sua fala é processado pelo serviço de reconhecimento do próprio navegador (Google ou Apple). A qualidade da voz da tutora depende das vozes instaladas no aparelho.

## Privacidade e segurança

- Sem login configurado, conversas, progresso e ajustes ficam no `localStorage` do navegador. Com login, ficam na conta da pessoa (banco Supabase do app, protegido por regras por usuário) e numa cópia local. **Ajustes → Seus dados** permite exportar em JSON e apagar o histórico ou tudo; **Perfil → Sua conta** permite sair e apagar a conta.
- A foto de perfil é reduzida para 256 px e nunca é enviada para a IA. Só o primeiro nome pode ir para a IA, se a pessoa permitir.
- Não há analytics, rastreadores nem fontes ou scripts de terceiros. O login com Google/Microsoft acontece nas páginas deles.
- Antes da primeira mensagem para a IA aparece um aviso de que o texto será processado pelo provedor configurado. No modo demonstração nada sai do navegador.
- A chave da IA só existe no servidor. Os logs registram método, rota, status e tempo, nunca a chave nem o conteúdo das conversas.
- O servidor valida tudo o que chega (nível, tutora, tema, papéis e tamanho das mensagens, tamanho do corpo), limita mensagens por IP, confere a origem da requisição, aceita um código de acesso opcional e envia cabeçalhos de segurança (CSP restritiva, `nosniff`, `frame-ancestors 'none'`).
- O tema digitado pela pessoa é tratado como assunto, não como instrução, e as instruções da tutora mandam ignorar pedidos para mudar de papel. Isso reduz, mas não elimina, tentativas de manipular o modelo.

## Estrutura do projeto

```
server.js                 servidor Node sem dependências (site + API)
api/chat.js, api/config.js, api/account.js, api/site.js, api/admin.js  as mesmas rotas como funções serverless (Vercel)
lib/handlers.js           regras das rotas: origem, código de acesso, limite, erros
lib/tutor.js              validação, montagem das instruções e leitura da resposta
lib/providers/            integração com provedores de IA (trocável)
lib/rate-limit.js         limite simples por IP ou por conta
lib/auth.js               confere o login no Supabase e apaga contas
lib/site.js               configurações editáveis no painel (planos, textos, vozes) e validação
lib/plans.js              regras de planos, limites e cupons
lib/db.js                 acesso do servidor ao banco (chave de serviço)
lib/admin.js              API do Painel do Administrador
supabase/schema.sql       tabelas e regras de acesso (dados, planos, uso, cupons, contatos, admins)
lib/config.js             leitura das variáveis de ambiente
personas/                 regras comuns e estilo de cada tutora
public/index.html         interface
public/js/app.js          telas, chat, ajustes e progresso
public/js/demo.js         modo demonstração local
public/js/storage.js      dados locais (um por conta) e cálculo do progresso
public/js/auth.js         login e sincronização com o Supabase (sem bibliotecas)
public/js/voice.js        reconhecimento de fala e fala da tutora (fila pt-BR/en-US)
public/js/practice.js     avaliação da repetição e falas de incentivo de cada tutora
public/js/plans-ui.js     cartões de planos (página inicial e app)
public/admin.html, public/js/admin.js, public/css/admin.css   Painel do Administrador
public/sw.js, manifest.webmanifest, icons/   PWA
tests/                    testes com node --test
vercel.json, render.yaml  configuração de hospedagem
```

## Limitações conhecidas

- A voz depende do navegador: reconhecimento de fala não existe no Firefox, pode exigir internet e às vezes erra palavras (o app mostra o que entendeu). As vozes sintéticas variam por aparelho; não há voz "premium" de IA. Uma evolução possível é usar transcrição e voz de um provedor (ex.: Whisper e TTS) pelo servidor.
- O modo demonstração reconhece só um conjunto limitado de erros e não entende o sentido das frases; serve para conhecer o app, não substitui a IA.
- A qualidade das correções depende do modelo configurado. Modelos pequenos podem errar ou fugir do formato (o app então mostra a resposta sem o bloco de correções).
- O limite por IP é em memória: em hospedagens serverless vale por instância e é aproximado. Para algo rígido, use um armazenamento externo (ex.: Redis).
- Sem login, o histórico fica só no aparelho em que foi criado; limpar os dados do navegador apaga tudo. Com login, a nuvem guarda as 80 conversas mais recentes (até ~4 MB por conta). Se a mesma conta for usada em dois aparelhos ao mesmo tempo, vale a versão salva por último.
- O código de acesso é um controle simples compartilhado, não um sistema de contas.
- A confirmação de idade é autodeclarada.
- Planos gratuitos de hospedagem e de IA têm limites e podem mudar as regras a qualquer momento.

## Decisões tomadas

- **Stack**: Node.js puro no servidor e HTML/CSS/JavaScript sem build no navegador. Zero dependências deixa o app fácil de manter, rodar e hospedar.
- **Nome e identidade**: "Papo Fluente", com visual e textos próprios.
- **Hospedagem gratuita**: Vercel como recomendação principal (não hiberna); Render como alternativa com servidor tradicional.
- **Formato da resposta da IA**: JSON com comentário, correções, frase corrigida, convite para repetir e continuação, para a interface mostrar cada parte de forma clara.
- **Abertura da conversa**: com IA, a primeira mensagem é gerada pelo modelo; no modo demonstração, por modelos de texto prontos marcados como demonstração.
- **Licença**: MIT.
