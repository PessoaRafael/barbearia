/**
 * Textos das mensagens e montagem do link wa.me.
 *
 * Fica separado de whatsapp.ts, que é "server-only" por causa do banco: a tela
 * do painel precisa escrever a mensagem no navegador para montar o link de
 * disparo, e não pode arrastar o cliente do Supabase junto.
 */

export type Template =
  | "agendamento_criado"
  | "pix_confirmado"
  | "pix_expirado"
  | "lembrete"
  | "cancelamento"
  | "mensalidade_vencendo"
  | "mensalidade_vencida"
  | "pago_sem_horario"
  | "vaga_liberada"
  | "retorno";

type Dados = Record<string, string>;

const TEXTOS: Record<Template, (d: Dados) => string> = {
  agendamento_criado: (d) =>
    `Fala ${d.cliente}! Seu horário na Johny Barbearia está marcado: ${d.servico} com ${d.barbeiro}, ${d.quando}. Qualquer coisa é só chamar aqui.`,

  pix_confirmado: (d) =>
    `${d.cliente}, o pix caiu e seu horário está confirmado: ${d.quando}. Te espero na cadeira.`,

  pix_expirado: (d) =>
    `${d.cliente}, o prazo do pix passou e o horário de ${d.quando} voltou para a agenda. Se ainda quiser, é só marcar de novo.`,

  lembrete: (d) =>
    `${d.cliente}, passando para lembrar: ${d.servico} com ${d.barbeiro} hoje ${d.quando}. Se não puder vir, avisa que eu libero a cadeira.`,

  cancelamento: (d) =>
    `${d.cliente}, seu horário de ${d.quando} foi cancelado. Quando quiser remarcar, é só entrar no link.`,

  // Com `link` (InfinitePay), paga por ali e o ciclo anda sozinho, como na vencida.
  mensalidade_vencendo: (d) =>
    d.link
      ? `${d.cliente}, sua mensalidade do Clube Johny vence ${d.quando}. São ${d.valor}, no pix ou cartão por aqui: ${d.link} Pagando até lá, seus cortes continuam valendo sem parar.`
      : `${d.cliente}, sua mensalidade do Clube Johny vence ${d.quando}. São ${d.valor} no pix ${d.pix}.`,

  // Com `link`, a mensalidade é paga pela InfinitePay e libera sozinha: a
  // chave pix sai da mensagem, senão o assinante paga nela e volta a esperar
  // o Johny conferir.
  mensalidade_vencida: (d) =>
    d.link
      ? `${d.cliente}, a mensalidade do Clube Johny venceu ${d.quando}. São ${d.valor}, no pix ou cartão por aqui: ${d.link} Assim que pagar, seus cortes voltam a valer sozinhos.`
      : `${d.cliente}, a mensalidade do Clube Johny venceu ${d.quando}. São ${d.valor} no pix ${d.pix} para os cortes continuarem valendo.`,

  pago_sem_horario: (d) =>
    `${d.cliente}, seu pagamento de ${d.valor} entrou, mas a reserva tinha vencido e o horário de ${d.quando} já era de outro cliente quando ele caiu. Me diz um horário novo que eu te encaixo sem pagar de novo, ou se preferir eu devolvo o valor.`,

  // 10/11 (Rafael): "já faz 30 dias do seu último corte", para quem não é do clube e não marcou de novo.
  retorno: (d) =>
    `${d.cliente}, já faz um mês do seu último corte aqui na Johny Barbearia. Bora dar aquele tapa no visual? É só escolher o horário: ${d.link}`,

  vaga_liberada: (d) =>
    `${d.cliente}, vagou um horário ${d.quando} na Johny Barbearia. Se ainda quiser, corre que é por ordem de chegada: ${d.link}`,
};

export function textoDe(template: Template, dados: Dados) {
  const monta = TEXTOS[template];
  return monta ? monta(dados) : "";
}

/** Link que abre o WhatsApp com a mensagem já escrita. */
export function linkWhatsapp(telefone: string, texto: string) {
  const digitos = telefone.replace(/\D/g, "");
  const comPais = digitos.startsWith("55") ? digitos : `55${digitos}`;
  return `https://wa.me/${comPais}?text=${encodeURIComponent(texto)}`;
}
