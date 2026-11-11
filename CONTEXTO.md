# Contexto do projeto — Johny Barbearia

Documento de passagem. Quem chega agora lê isto antes de mexer em qualquer
coisa. Escrito em 15/10/2026.

---

## 1. Quem é quem

- **Rafael Pessoa** — desenvolvedor, dono do repositório. Fala em português,
  direto, sem rodeio. É quem roda as migrations.
- **Johny** — dono da barbearia. Usa o `/painel` no celular e num notebook,
  quase sempre com a máquina de cortar na outra mão. Não é técnico.
- **Davi** e **Anderson** — barbeiros. Usam só o `/agenda`, que é a agenda
  deles. **Não veem preço, caixa, clube nem lista de clientes.**
- A barbearia fica na R. Djalma Maranhão, Nova Descoberta, Natal/RN.

---

## 2. O que é

Sistema de agendamento + clube de assinatura de uma barbearia só. Em produção,
com dinheiro de verdade passando por ele todo dia.

- **Next.js 15** (App Router) + TypeScript + Tailwind 3.4
- **Supabase** (Postgres + PostgREST) — sem ORM, chamadas REST e RPC
- **Vercel**: https://barbearia-phi-nine.vercel.app
- Fuso fixo: `America/Fortaleza` (`-03:00`). Nunca usar o relógio do servidor.

---

## 3. Como se trabalha aqui

### Idioma
**Tudo em português**: nome de arquivo, função, variável, tabela, coluna,
comentário, mensagem de commit. `reservar`, `encerrar_atendimento`,
`mensalidadesVencendo`, `agoraNaCasa`. Inglês só no que vem de biblioteca.

### Comentários
Comentário aqui explica **por que**, não o que, e quase sempre cita o incidente
real que originou a regra. Exemplo do código:

```ts
// Só lança se ninguém lançou antes por este atendimento. O pix confirmado já
// cria a entrada, e encerrar depois criava a segunda: o mesmo dinheiro entrava
// duas vezes no caixa. Foram R$ 730 a mais em uma semana.
```

Segue esse tom. Não escreva `// incrementa o contador`.

### Commits
Mensagem em português **sem acento** (ASCII puro — o terminal do Windows
corrompe), assunto curto, corpo explicando o porquê, e a linha de co-autoria no
fim. Exemplo real:

```
Data invalida numa data valida

A barra do \d sumiu quando o arquivo foi gerado, e o regex virou
/^d{4}-d{2}-d{2}$/ - que so aceita a data literal "dddd-dd-dd".
```

### Fluxo de publicação
```
npx tsc --noEmit        # não existe script "typecheck"
npm run build
git commit / git push origin main
npm run atualizar       # derruba o cache da landing na Vercel
```

### Migrations — leia com atenção
`supabase/migrations/NNNN_nome.sql`, numeradas, em português, com cabeçalho
explicando o problema que resolvem.

**O assistente não consegue rodar SQL.** Só tem PostgREST com a service-role
key: dá para ler e escrever dados, não dá para criar coluna nem função. Toda
migration volta para o Rafael rodar no SQL Editor do Supabase, **um arquivo por
vez**.

Regra que já custou caro: **se o código novo lê coluna nova, o SQL roda ANTES
do push.** Já aconteceu de subir primeiro e derrubar o agendamento inteiro até
a migration rodar. Quando for só função nova (RPC), dá para subir antes — o
botão só não funciona até rodar.

O Supabase avisa "this query includes destructive operations" quando o arquivo
tem `delete` ou `revoke` dentro do corpo de uma função. É falso positivo, pode
confirmar.

---

## 4. Segurança

- **RLS ligado com zero policies** em todas as tabelas = nega tudo. O acesso
  real passa por funções `SECURITY DEFINER` (`app.resolver`, `app.exigir_dono`).
- `SUPABASE_SERVICE_ROLE_KEY` só no servidor. Nunca no cliente.
- Acesso por **chave**, não por senha: `scrypt$16384$8$1$salt$hash` no banco,
  texto puro só existe no instante em que é gerada. Perdeu, gera outra.
- Sessão em cookie httpOnly assinado com HMAC. Papéis: `owner`, `barber`,
  `client`.
- **Esconder botão não é trancar.** Toda restrição de tela tem que ter a trava
  correspondente na server action (`exigirDono` vs `exigirEquipe`) e, quando
  existe, na função do Postgres.
- Nunca pedir nem aceitar token/chave colado no chat.

---

## 5. Mapa de telas

| Rota | Quem usa | O que é |
|---|---|---|
| `/` | cliente | landing, vitrine de serviços e planos (cache de 10 min) |
| `/agendar` | cliente | fluxo de marcação, carrinho de vários serviços |
| `/bot` | cliente | marcação por chat (pouco usado: 2 agendamentos até hoje) |
| `/meu-agendamento/[token]` | cliente | ver/cancelar, sem app e sem senha |
| `/clube` + `/entrar` | assinante | área do clube, entra pela chave |
| `/painel` | **só Johny** | agenda, caixa, pix, clube, clientes, serviços |
| `/agenda` | barbeiros | só a agenda do próprio, sem dinheiro |
| `/mural/[token]` | tablet da bancada | agendamentos do dia em colunas, sem preço |
| `/relatorio` | Johny | relatório do dia em PDF |

O token do mural fica em `barbershops.mural_token`. O mural tem manifest
próprio (`/mural/[token]/manifest.webmanifest`) para o ícone do tablet abrir
nele, e não no painel.

---

## 6. Armadilhas que já morderam

1. **Ambiguidade de FK.** Depois da 0024, `appointments` tem dois caminhos para
   `services` (direto e via `appointment_services`). Todo embed precisa de
   `services!service_id(...)` ou o PostgREST devolve **300 / PGRST201**. Isso já
   quebrou quatro telas de uma vez.

2. **Vários serviços no mesmo horário.** A verdade está em
   `appointment_services`, não em `appointments.service_id` (que é só o
   principal). Ler só o principal fez "Máquina & tesoura + Barba" aparecer como
   "Máquina & tesoura · 30 min" em cinco telas. A duração real é
   `fim - inicio`, nunca a soma dos serviços: **dois serviços juntos levam 15
   minutos a menos** (migration 0025).

3. **`agoraNaCasa()` devolve string `"HH:MM"`**, não `Date`. `hojeNaCasa()`
   devolve `"AAAA-MM-DD"`. Comparar com `new Date()` dá erro de tipo ou, pior,
   resultado errado.

4. **Telefone é a identidade do cliente.** `telefoneChave()` normaliza (tira o
   55 da frente só quando sobram 10-11 dígitos). Já criou cliente duplicado e um
   cliente pagou R$ 90 por um corte que era do clube.

5. **Gerar arquivo por script come o `\` de regex.** Aconteceu duas vezes:
   `/^\d{4}-\d{2}-\d{2}$/` virou `/^d{4}-d{2}-d{2}$/` e recusou toda data
   válida; `/\D/g` virou `/D/g`. Prefira a ferramenta de edição direta para
   regex, ou use `[0-9]` e `[^0-9]`, que não dependem de escape.

6. **Windows + Git Bash.** `/tmp` não existe (vira `C:\tmp`). Use o scratchpad
   da sessão. Here-string de PowerShell (`@'...'@`) dentro do Bash corrompe o
   texto.

7. **Checar o retorno do PATCH.** Já escrevi `status: 'cancelado'` num enum que
   não tem esse valor; o banco recusou calado e eu achei que tinha funcionado.

---

## 7. Como está a casa hoje (15/10/2026)

- **51 assinaturas ativas**, 2 vencidas, 3 canceladas.
- Planos visíveis: Corte ilimitado (R$ 129,99), Corte + Barba (R$ 189,99),
  Barba (R$ 129,99) — todos segunda a quinta.
- Planos ocultos `corte_antigo` e `corte_barba_antigos`: mesmos preços, mas
  **até sábado**. Servem para liberar sábado a quem o Johny prometeu. O painel
  troca de um para o outro pelo botão "+ sábado".
- ~13 agendamentos por dia.
- Push: 5 aparelhos inscritos (Davi, Anderson e o Johny). **Isso já funciona** —
  era pendência antiga.
- Pagamento: pix manual (Johny confere no extrato e clica "Recebi") + Stripe
  para cartão. PagBank foi abandonado (exige homologação que a conta do Johny
  não tem).

---

## 8. Por que o código é paranóico com dinheiro

Lista real de estragos que já aconteceram em produção. Toda trava do código
veio de uma destas:

| O que houve | Estrago |
|---|---|
| Serviço combo criado sem `coberto_pelo_clube` | 6 assinantes cobrados R$ 80 |
| Pix e encerramento lançando os dois no caixa | R$ 730 a mais numa semana |
| Cartão abandonado aparecendo na aba de pix | cliente (Iuri) perdeu a cadeira |
| Telefone com +55 criando cliente duplicado | cliente pagou R$ 90 à toa |
| Johny encostou em "Recebi o mês" sem querer | mensalidade de R$ 189,99 sumiu da cobrança |

Daí a regra geral: **todo botão que mexe em dinheiro tem que ter volta**, e
desfazer só pode apagar o que aquele clique criou.

---

## 9. O que foi feito nas últimas duas semanas

- `0032` — **desfazer a renovação**: a assinatura guarda o ciclo anterior;
  "Desfazer" fica 7 dias na tela. Quem ainda não venceu pergunta antes.
- `0033` — **descheck**: desfazer "Concluir", "Faltou", "Recebi" e "Não caiu".
  O último devolve o horário cancelado ao cliente. Tudo só na área do Johny.
- **Editar o vencimento** direto no "até 04/10" (sem SQL, só server action).
- **Botão "+ sábado"** por assinante (troca para o plano gêmeo).
- **Vários serviços** aparecendo certo no link do cliente, no mural, no
  lembrete, no pix a conferir e no relatório.
- **Hora em destaque** no link do cliente (estava sendo cortada em 360px).

### Redesign da landing: foi revertido
Numa tentativa de tirar "cara de IA" da landing eu mudei hero, planos e equipe.
O Rafael mandou reverter e deixar como estava (`4b62135` reverte `63e5553`).
**Não refaça isso sem ele pedir.** Se um dia quiser, o único pedaço que era
informação nova e não enfeite era o "Aberto agora · até 18:30".

---

## 10. Pendências

1. **Rodar a migration `0029_servico_que_combina.sql`** — é a única escrita e
   não rodada. Conserta o serviço combo que cobra do pessoal do clube. Enquanto
   isso o serviço está desativado e renomeado `[NAO USAR] Máquina & tesoura +
   Barba`. **Se alguém reativar sem rodar a 0029, volta a cobrar R$ 80 de
   assinante.**
2. **Assinatura recorrente no cartão está escrita mas desligada**: nenhum plano
   tem `stripe_price_id` preenchido.
3. **InfinitePay** — pix grátis e taxa baixa, chegou a ser investigado, depende
   da InfiniteTag do Johny. Nunca começou.
4. **O bot quase não é usado** (2 agendamentos). Ninguém investigou por quê.
5. **Dinheiro recebido a mais que o Johny decidiu se devolve**: Davi de Rodrigo
   R$ 35 e Germek R$ 45. (Os R$ 160 do Gabriel e do Albertino já viraram
   lançamento de "acerto" no caixa.)

---

## 11. Como o Rafael gosta de trabalhar

- Pergunta curta, resposta curta. Ele escreve "commita ai", "rodei, vai",
  "se liga". Responda no mesmo tom, em português.
- Ele quer saber **exatamente qual SQL rodar** e em que ordem, antes do push.
- Ele reage mal a escopo esticado. Quando o "Desfazer" apareceu também na tela
  dos barbeiros, a resposta foi: *"oxe pq de anderson? essa parte de pagamento
  é com Johny po"*. Na dúvida sobre permissão, é do Johny.
- Ele reage mal a mudança de visual que não pediu.
- Quando errar, assuma em uma frase e siga. Sem ladainha.
- Vários pedidos chegam como foto da tela do Johny ou recado dele pelo
  WhatsApp. O "cliente" do pedido costuma ser o Johny, não o Rafael.

## Robo do WhatsApp (10/11/2026)

- O cron da manha (`/api/cron/lembretes`) tambem enfileira, para o cliente: `mensalidade_vencendo` 3 dias antes do `ciclo_fim` (um por assinatura e ciclo, com o link da InfinitePay quando ligada) e `retorno` para quem tem `ultimo_corte_em` de 30 dias atras, sem clube ativo, sem horario marcado e sem aviso nos ultimos 25 dias.
- Quem manda a fila e o robo em `Desktop/johny-disparo` (fora do git): Baileys no WhatsApp do Johny, painel em localhost:3391, le e marca a tabela `notifications` com a chave de servico do `.env.local` daqui. Usa os mesmos textos de `lib/notify/textos.ts`. Sem o robo ligado, a fila continua no painel para o wa.me.
