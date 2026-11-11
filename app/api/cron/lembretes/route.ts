import { NextResponse, type NextRequest } from "next/server";

import { hojeNaCasa } from "@/lib/agenda/dias";
import { linkDaMensalidade } from "@/lib/clube/link";
import { moedaCentavos } from "@/lib/formato";
import { infinitepayLigado } from "@/lib/payments/infinitepay";
import { clienteServico } from "@/lib/supabase/servidor";

/** "2026-11-13" daqui a `n` dias, no calendário da casa. */
function diaDaCasa(n: number) {
  const d = new Date(`${hojeNaCasa()}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const primeiroNome = (nome?: string | null) => (nome ?? "").trim().split(/\s+/)[0] ?? "";
const um = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/**
 * Enfileira os lembretes do dia e marca as mensalidades vencidas.
 *
 * Roda uma vez por manhã, não de hora em hora: o plano Hobby da Vercel só
 * aceita cron diário. Como a mensagem fica numa fila para o Johny disparar no
 * wa.me, juntar o dia inteiro de uma vez funciona melhor do que pingar de hora
 * em hora, ele abre a fila e manda tudo.
 */

export const dynamic = "force-dynamic";

export async function GET(requisicao: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || requisicao.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }

  const supabase = clienteServico();

  // lembrete_horas fica no banco para quando houver API oficial de WhatsApp e
  // der para disparar na hora exata. No digest diário ele não é usado.
  const { data: casas } = await supabase.from("barbershops").select("id");

  let enfileirados = 0;

  for (const casa of casas ?? []) {
    // Daqui até o fim do expediente de hoje, no fuso da casa.
    const de = new Date();
    const hoje = new Date(
      de.toLocaleString("en-US", { timeZone: "America/Fortaleza" }),
    );
    const ate = new Date(de);
    ate.setUTCHours(ate.getUTCHours() + (24 - hoje.getHours()));

    const { data: proximos } = await supabase
      .from("appointments")
      .select(
        "id, inicio, service_id, clients(nome, telefone), services!service_id(nome), barbers(apelido), appointment_services(service_id, services(nome))",
      )
      .eq("barbershop_id", casa.id)
      .eq("status", "confirmado")
      .gte("inicio", de.toISOString())
      .lt("inicio", ate.toISOString());

    for (const item of proximos ?? []) {
      // Um lembrete por agendamento: o payload guarda o id para conferir.
      const { count } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("template", "lembrete")
        .eq("payload->>agendamento", item.id);

      if (count) continue;

      const cliente = Array.isArray(item.clients) ? item.clients[0] : item.clients;
      const servico = Array.isArray(item.services) ? item.services[0] : item.services;
      const barbeiro = Array.isArray(item.barbers) ? item.barbers[0] : item.barbers;

      /**
       * O lembrete fala de tudo o que ele marcou.
       *
       * Quem marcou cabelo e barba e recebe "seu Máquina & tesoura é amanhã"
       * chega achando que a barba se perdeu — e liga para perguntar, que é
       * justamente o que o lembrete existe para evitar.
       */
      const extras = ((item.appointment_services ?? []) as {
        service_id: string;
        services: { nome: string } | { nome: string }[] | null;
      }[])
        .filter((i) => i.service_id !== item.service_id)
        .map((i) => (Array.isArray(i.services) ? i.services[0] : i.services)?.nome)
        .filter((n): n is string => Boolean(n));

      const servicos = [servico?.nome, ...extras].filter(Boolean).join(" + ");

      await supabase.from("notifications").insert({
        barbershop_id: casa.id,
        destino: "cliente",
        template: "lembrete",
        telefone: cliente?.telefone ?? null,
        payload: {
          agendamento: item.id,
          cliente: cliente?.nome?.split(" ")[0] ?? "",
          servico: servicos,
          barbeiro: barbeiro?.apelido ?? "",
          quando: new Date(item.inicio).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "America/Fortaleza",
          }),
        },
      });

      enfileirados++;
    }
  }

  // O clube perto de vencer e quem sumiu há um mês (10/11, Rafael): vão para a
  // mesma fila, e o robô do WhatsApp do Johny manda (Desktop/johny-disparo).
  const site = (process.env.SITE_URL ?? "").replace(/\/$/, "");
  for (const casa of casas ?? []) {
    enfileirados += await clubeVencendo(supabase, casa.id);
    if (site) enfileirados += await retornoDeUmMes(supabase, casa.id, `${site}/agendar`);
  }

  const { data: vencidas } = await supabase.rpc("vencer_assinaturas");

  return NextResponse.json({ enfileirados, vencidas: vencidas ?? 0 });
}

type Supabase = ReturnType<typeof clienteServico>;

/** Três dias antes do fim do ciclo, um aviso por assinatura e por ciclo. */
async function clubeVencendo(supabase: Supabase, casaId: string) {
  const vence = diaDaCasa(3);
  const { data: casa } = await supabase.from("barbershops").select("pix_key").eq("id", casaId).single();
  const { data: lista } = await supabase
    .from("subscriptions")
    .select("id, client_id, ciclo_fim, preco_centavos, clients(nome, telefone)")
    .eq("barbershop_id", casaId)
    .eq("status", "ativa")
    .eq("ciclo_fim", vence);

  let n = 0;
  for (const s of lista ?? []) {
    const { count } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("template", "mensalidade_vencendo")
      .eq("destino", "cliente")
      .eq("payload->>assinatura", s.id)
      .eq("payload->>ciclo", s.ciclo_fim);
    if (count) continue;

    const cliente = um(s.clients as never) as { nome: string; telefone: string } | null;
    if (!cliente?.telefone) continue;
    const [, mes, dia] = String(s.ciclo_fim).split("-");
    await supabase.from("notifications").insert({
      barbershop_id: casaId,
      destino: "cliente",
      template: "mensalidade_vencendo",
      telefone: cliente.telefone,
      payload: {
        assinatura: s.id,
        ciclo: s.ciclo_fim,
        cliente: primeiroNome(cliente.nome),
        quando: `dia ${dia}/${mes}`,
        valor: moedaCentavos(s.preco_centavos as number),
        pix: casa?.pix_key ?? "",
        ...(infinitepayLigado() ? { link: linkDaMensalidade(s.client_id as string) } : {}),
      },
    });
    n++;
  }
  return n;
}

/**
 * "Já faz 30 dias do seu último corte": quem cortou há 30 dias, não é do clube
 * (o assinante vem quando quer) e não tem horário marcado. Um aviso a cada 25
 * dias no máximo, para não virar cobrança.
 */
async function retornoDeUmMes(supabase: Supabase, casaId: string, link: string) {
  const dia = diaDaCasa(-30);
  const { data: clientes } = await supabase
    .from("clients")
    .select("id, nome, telefone")
    .eq("barbershop_id", casaId)
    .gte("ultimo_corte_em", `${dia}T00:00:00-03:00`)
    .lt("ultimo_corte_em", `${diaDaCasa(-29)}T00:00:00-03:00`);

  let n = 0;
  for (const c of clientes ?? []) {
    if (!c.telefone) continue;
    const { count: clube } = await supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("client_id", c.id)
      .eq("status", "ativa");
    if (clube) continue;
    const { count: marcado } = await supabase
      .from("appointments")
      .select("id", { count: "exact", head: true })
      .eq("client_id", c.id)
      .in("status", ["confirmado", "pendente_pagamento"])
      .gte("inicio", new Date().toISOString());
    if (marcado) continue;
    const desde = new Date(Date.now() - 25 * 86400000).toISOString();
    const { count: avisado } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("template", "retorno")
      .eq("payload->>cliente_id", c.id)
      .gte("criado_em", desde);
    if (avisado) continue;

    await supabase.from("notifications").insert({
      barbershop_id: casaId,
      destino: "cliente",
      template: "retorno",
      telefone: c.telefone,
      payload: { cliente_id: c.id, cliente: primeiroNome(c.nome), link },
    });
    n++;
  }
  return n;
}
