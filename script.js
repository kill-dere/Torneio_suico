/**
 * Torneio Suíço de Magic: The Gathering
 *
 * Gerencia jogadores, emparelhamentos (sistema suíço), resultados, classificação,
 * pódio, badges e timer. Tudo roda no navegador e o estado fica no localStorage.
 *
 * Arquivos: index.html (estrutura) · style.css (visual) · script.js (este arquivo).
 * As funções são globais porque o HTML usa atributos onclick/oninput.
 */

/* ==========================================================
   1. CONSTANTES E ESTADO
   ========================================================== */

// Atalho para document.querySelector.
// M = paleta de mana: letra → [cor, nome]  |  K = lista das letras (W, U, B, R, G).
const $ = (s) => document.querySelector(s),
  M = {
    W: ['#f4e9b8', 'Branco'],
    U: ['#3b9cff', 'Azul'],
    B: ['#9a7bbd', 'Preto'],
    R: ['#ff5438', 'Vermelho'],
    G: ['#2fcf72', 'Verde'],
  },
  K = Object.keys(M);

// Estado do torneio (salvo no localStorage):
//   name, grp, logo → título do torneio, nome do grupo e logo
//   players        → [{ id, name, deck, c (cor), im (foto), me (minha mesa) }]
//   rounds         → total de rodadas; cur → rodada exibida; done → torneio encerrado
//   rs             → rodadas; cada mesa é { a, b, r (a/b/d), ga, gb (games), t (hora) }
//   te, pz, min    → timer: fim da rodada, tempo restante em pausa e minutos por rodada
// nc = cor de mana selecionada no formulário de cadastro.
let S = { name: 'Meu Torneio de Magic', rounds: 0, players: [], rs: [], cur: 0, done: false },
  nc = 'W';

// pr  → posição anterior de cada jogador (para destacar quem subiu).
// nim → foto do jogador que está sendo cadastrado.
let pr = {},
  nim = '';

// Placares disponíveis em cada mesa: [vencedor (a/b/d), games de A, games de B, rótulo].
const SC = [
  ['a', 2, 0, '2-0'],
  ['a', 2, 1, '2-1'],
  ['d', 1, 1, 'Empate'],
  ['b', 1, 2, '1-2'],
  ['b', 0, 2, '0-2'],
];

/* ==========================================================
   2. PERSISTÊNCIA (localStorage)
   ========================================================== */

// Restaura o torneio salvo, se existir.
try {
  const s = JSON.parse(localStorage.getItem('mtg-swiss'));
  if (s && s.players) S = s;
} catch (e) {}

// Restaura o tema escolhido pelo usuário.
try {
  const t = localStorage.getItem('mtg-th');
  if (t) document.documentElement.dataset.theme = t;
} catch (e) {}

// Grava o estado no navegador (erros de armazenamento são ignorados).
const save = () => {
  try {
    localStorage.setItem('mtg-swiss', JSON.stringify(S));
  } catch (e) {}
};

/* ==========================================================
   3. UTILITÁRIOS
   ========================================================== */

// Escapa HTML para exibir texto digitado pelo usuário com segurança.
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );

// P(id) → jogador pelo id  |  nid() → próximo id livre.
const P = (id) => S.players.find((p) => p.id == id),
  nid = () => S.players.reduce((m, p) => Math.max(m, p.id), 0) + 1;

// Avatar redondo: foto do jogador ou a letra da cor de mana (s = versão pequena).
const ava = (p, s) =>
  `<span class='av${s ? ' sm' : ''}' style='--c:${M[p.c][0]}'>${p.im ? `<img src='${p.im}' alt=''>` : p.c}</span>`;

// Abre o seletor de imagem, recorta em quadrado (96×96) e entrega o resultado como data URL.
function up(cb) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = 'image/*';
  i.onchange = () => {
    const f = i.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas'),
          s = Math.min(im.width, im.height);
        c.width = c.height = 96;
        c.getContext('2d').drawImage(
          im,
          (im.width - s) / 2,
          (im.height - s) / 2,
          s,
          s,
          0,
          0,
          96,
          96,
        );
        cb(c.toDataURL('image/jpeg', 0.8));
      };
      im.src = r.result;
    };
    r.readAsDataURL(f);
  };
  i.click();
}

// Alterna entre tema claro e escuro e guarda a escolha.
function th() {
  const r = document.documentElement,
    d = r.dataset.theme
      ? r.dataset.theme == 'dark'
      : matchMedia('(prefers-color-scheme:dark)').matches;
  r.dataset.theme = d ? 'light' : 'dark';
  try {
    localStorage.setItem('mtg-th', r.dataset.theme);
  } catch (e) {}
}

// Exibe o logo enviado no lugar da roda de mana.
function logo() {
  const w = $('.wh');
  w.classList.toggle('lg', !!S.logo);
  if (S.logo) w.innerHTML = `<img src='${S.logo}' alt=''>`;
}

/* ==========================================================
   4. LÓGICA DO TORNEIO
   ========================================================== */

/**
 * Calcula a classificação.
 * Pontos: vitória 3, empate 1, bye conta como vitória.
 * Desempate: OMW (média de vitórias dos oponentes, mínimo 33%) e depois GW (vitórias em games).
 * Retorna os jogadores ordenados, com pts, w/d/l, omw e gwp.
 */
function stand() {
  const m = {};
  S.players.forEach((p) => (m[p.id] = { p, pts: 0, w: 0, d: 0, l: 0, by: 0, o: [], gw: 0, gp: 0 }));
  S.rs.forEach((r) =>
    r.forEach((x) => {
      if (!x.r) return;
      const A = m[x.a];
      if (x.b == null) {
        A.pts += 3;
        A.w++;
        A.by++;
        return;
      }
      const B = m[x.b],
        ga = x.ga ?? (x.r == 'a' ? 2 : x.r == 'b' ? 0 : 1),
        gb = x.gb ?? (x.r == 'b' ? 2 : x.r == 'a' ? 0 : 1);
      A.o.push(x.b);
      B.o.push(x.a);
      A.gw += ga;
      B.gw += gb;
      A.gp += ga + gb;
      B.gp += ga + gb;
      if (x.r == 'a') {
        A.pts += 3;
        A.w++;
        B.l++;
      } else if (x.r == 'b') {
        B.pts += 3;
        B.w++;
        A.l++;
      } else {
        A.pts++;
        B.pts++;
        A.d++;
        B.d++;
      }
    }),
  );
  const mw = (o) => {
    const n = o.w + o.d + o.l - o.by;
    return n > 0 ? Math.max(0.33, (o.pts - 3 * o.by) / (3 * n)) : 0.33;
  };
  const a = Object.values(m);
  a.forEach((x) => (x.omw = x.o.length ? x.o.reduce((s, i) => s + mw(m[i]), 0) / x.o.length : 0));
  a.forEach((x) => (x.gwp = x.gp ? x.gw / x.gp : 0));
  return a.sort(
    (x, y) => y.pts - x.pts || y.omw - x.omw || y.gwp - x.gwp || x.p.name.localeCompare(y.p.name),
  );
}

/**
 * Gera as mesas da próxima rodada (sistema suíço).
 * 1ª rodada: sorteio. Demais: por classificação, evitando repetir confrontos (backtracking).
 * Número ímpar de jogadores: bye para o pior colocado que ainda não teve bye.
 */
function pair() {
  let l = stand().map((x) => x.p.id);
  if (!S.rs.length) l.sort(() => Math.random() - 0.5);
  let bye = null;
  if (l.length % 2) {
    const had = (id) => S.rs.some((r) => r.some((m) => m.a == id && m.b == null));
    for (let i = l.length - 1; i >= 0; i--)
      if (!had(l[i])) {
        bye = l[i];
        break;
      }
    if (bye == null) bye = l[l.length - 1];
    l = l.filter((i) => i != bye);
  }
  const pl = (a, b) =>
    S.rs.some((r) => r.some((m) => (m.a == a && m.b == b) || (m.a == b && m.b == a)));
  let n = 0;
  const go = (q) => {
    if (!q.length) return [];
    if (++n > 5e4) return null;
    const [a, ...r] = q;
    for (let i = 0; i < r.length; i++) {
      if (pl(a, r[i])) continue;
      const t = go(r.filter((_, j) => j != i));
      if (t) return [[a, r[i]], ...t];
    }
    return null;
  };
  let ps = go(l);
  if (!ps) {
    ps = [];
    for (let i = 0; i < l.length; i += 2) ps.push([l[i], l[i + 1]]);
  }
  const out = ps.map(([a, b]) => ({ a, b, r: null }));
  if (bye != null) out.push({ a: bye, b: null, r: 'a' });
  return out;
}

// Badges automáticas (só com dados do torneio): Invicto, Pacifista, Lanterna e Mais rápido.
function bd(st) {
  const o = {},
    g = (x) => x.w + x.d + x.l;
  st.forEach((x) => (o[x.p.id] = []));
  st.forEach((x) => {
    if (g(x) > 1 && !x.l) o[x.p.id].push('🔥 Invicto');
    if (x.d > 1 && x.d == Math.max(...st.map((y) => y.d))) o[x.p.id].push('🕊 Pacifista');
  });
  if (st.length > 3 && g(st[st.length - 1]) > 1) o[st[st.length - 1].p.id].push('🏮 Lanterna');
  let b = null;
  S.rs.forEach((r, i) =>
    r.forEach((m) => {
      if (m.t && m.b != null && (m.r == 'a' || m.r == 'b') && S.ts && S.ts[i]) {
        const d = m.t - S.ts[i];
        if (!b || d < b.d) b = { d, id: m.r == 'a' ? m.a : m.b };
      }
    }),
  );
  if (b) o[b.id].push('⚡ Mais rápido');
  return o;
}

/* ==========================================================
   5. AÇÕES DOS JOGADORES
   ========================================================== */

// Seleciona a cor de mana no formulário (só atualiza o destaque, sem recriar a tela).
function pick(c) {
  nc = c;
  document.querySelectorAll('.pk').forEach((b) => b.classList.toggle('sel', b.dataset.c == c));
}

// Troca a cor de mana de um jogador já cadastrado (b = botão da orbe).
function cyc(id, b) {
  const p = P(id);
  p.c = K[(K.indexOf(p.c) + 1) % 5];
  b.style.setProperty('--c', M[p.c][0]);
  b.textContent = p.c;
  save();
}

// Cadastra um jogador (apelido, deck, cor e foto) e já sugere a próxima cor.
function add() {
  const n = $('#pn').value.trim();
  if (!n) return $('#pn').focus();
  S.players.push({ id: nid(), name: n, deck: $('#pd').value.trim(), c: nc, im: nim });
  nim = '';
  pick(K[(K.indexOf(nc) + 1) % 5]);
  save();
  render();
  $('#pl').lastElementChild.classList.add('pop');
  $('#pn').focus();
}

// Remove um jogador.
function del(id) {
  S.players = S.players.filter((p) => p.id != id);
  save();
  render();
}

// Preenche 8 jogadores de exemplo.
function demo() {
  ['Jace', 'Liliana', 'Chandra', 'Nissa', 'Gideon', 'Teferi', 'Garruk', 'Ajani'].forEach((n, i) =>
    S.players.push({ id: nid(), name: n, deck: '', c: K[i % 5] }),
  );
  save();
  render();
}

// Troca a foto de um jogador.
function av(id) {
  up((d) => {
    P(id).im = d;
    save();
    render();
  });
}

// Marca (ou desmarca) o jogador cuja mesa será destacada nas rodadas (★).
function me(id) {
  S.players.forEach((p) => (p.me = p.id == id && !p.me));
  save();
  render();
}

/* ==========================================================
   6. AÇÕES DO TORNEIO
   ========================================================== */

// Mostra o skeleton, gera a rodada (f) após 650 ms e reinicia o timer.
function gen(f) {
  const a = $('#app');
  a.className = '';
  a.innerHTML = `<div class='mg'>${`<div class='card sk'></div>`.repeat(Math.ceil(S.players.length / 2))}</div>`;
  setTimeout(() => {
    f();
    (S.ts = S.ts || [])[S.rs.length - 1] = S.te = Date.now();
    S.te += (S.min || 50) * 6e4;
    S.pz = 0;
    save();
    render(1);
  }, 650);
}

// Inicia o torneio: define as rodadas (padrão ceil(log2(jogadores))) e sorteia a 1ª rodada.
function start() {
  S.rounds = S.rounds || Math.max(1, Math.ceil(Math.log2(S.players.length)));
  gen(() => {
    S.rs = [pair()];
    S.cur = 0;
    S.done = false;
    S.ts = [];
  });
}

// Gera a próxima rodada ou, se foi a última, encerra o torneio com confete.
function next() {
  if (S.rs.length >= S.rounds) {
    S.done = true;
    S.te = 0;
    save();
    render();
    confetti(90);
    return;
  }
  gen(() => {
    S.rs.push(pair());
    S.cur = S.rs.length - 1;
  });
}

// Lança o placar k (índice de SC) da mesa i; clicar de novo no mesmo botão desfaz.
function res(i, k, ev) {
  const m = S.rs[S.cur][i],
    [v, ga, gb] = SC[k],
    same = m.r == v && m.ga == ga && m.gb == gb;
  Object.assign(m, same ? { r: null, ga: null, gb: null, t: 0 } : { r: v, ga, gb, t: Date.now() });
  save();
  render();
  const e = $(`[data-m='${i}']`);
  e && e.classList.add('pop');
  same || burst(ev.clientX, ev.clientY);
}

// Reinicia o torneio mantendo os jogadores (pede confirmação com um segundo clique).
function reset(b) {
  if (!b.dataset.a) {
    b.dataset.a = 1;
    b.textContent = 'Tem certeza? Clique de novo';
    setTimeout(() => {
      b.dataset.a = '';
      b.textContent = 'Novo torneio';
    }, 3000);
    return;
  }
  S.rs = [];
  S.cur = 0;
  S.done = false;
  S.rounds = 0;
  S.ts = [];
  S.te = 0;
  S.pz = 0;
  save();
  render();
}

/* ==========================================================
   7. EFEITOS VISUAIS E TIMER
   ========================================================== */

// Chuva de confete com n peças (usada no campeão).
function confetti(n = 80) {
  const c = ['#e8b94a', '#8f7cff', '#ff5438', '#3b9cff', '#2fcf72'];
  for (let i = 0; i < n; i++) {
    const e = document.createElement('i');
    e.className = 'cf';
    e.style.cssText = `left:${Math.random() * 100}vw;background:${c[i % 5]};animation-duration:${2.5 + Math.random() * 3}s;animation-delay:${Math.random() * 1.5}s`;
    document.body.append(e);
    setTimeout(() => e.remove(), 8000);
  }
}

// Pequena explosão de confete no ponto (x, y) ao lançar um resultado.
function burst(x, y) {
  const c = ['#e8b94a', '#8f7cff', '#ff5438', '#3b9cff', '#2fcf72'];
  for (let i = 0; i < 18; i++) {
    const e = document.createElement('i'),
      a = Math.random() * 6.28,
      d = 40 + Math.random() * 70;
    e.className = 'bs';
    e.style.cssText = `left:${x}px;top:${y}px;background:${c[i % 5]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
    document.body.append(e);
    setTimeout(() => e.remove(), 800);
  }
}

// Pausa ou retoma o timer da rodada.
function tg() {
  if (S.pz) {
    S.te = Date.now() + S.pz;
    S.pz = 0;
  } else S.pz = Math.max(1, S.te - Date.now());
  save();
  tick();
}

// Atualiza o anel e o texto do timer (verde → amarelo → vermelho conforme o tempo acaba).
function tick() {
  const t = $('#tt'),
    g = $('#rg');
  if (!t || !S.te) return;
  const rem = S.pz || Math.max(0, S.te - Date.now()),
    f = Math.min(1, rem / ((S.min || 50) * 6e4)),
    s = Math.ceil(rem / 1e3);
  g.style.strokeDashoffset = 170 * (1 - f);
  g.style.stroke = f > 0.5 ? '#2fcf72' : f > 0.2 ? '#e8b94a' : '#ff5438';
  t.textContent =
    String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

// Compartilha o resumo do pódio (Web Share) ou copia o texto para a área de transferência.
async function shr(b) {
  const t =
    '🏆 ' +
    S.name +
    '\n' +
    stand()
      .slice(0, 3)
      .map((x, i) => ['🥇', '🥈', '🥉'][i] + ' ' + x.p.name + ' (' + x.pts + ' pts)')
      .join('\n');
  try {
    if (navigator.share) await navigator.share({ text: t });
    else {
      await navigator.clipboard.writeText(t);
      b.textContent = 'Copiado!';
      setTimeout(() => (b.textContent = 'Compartilhar'), 1800);
    }
  } catch (e) {}
}

// Efeito 3D nos elementos .tilt, que acompanha o ponteiro do mouse.
document.addEventListener('pointermove', (e) => {
  const c = e.target.closest && e.target.closest('.tilt');
  document.querySelectorAll('.tilt.t').forEach((x) => {
    if (x !== c) {
      x.classList.remove('t');
      x.style.transform = '';
    }
  });
  if (!c || e.pointerType == 'touch') return;
  const r = c.getBoundingClientRect(),
    x = (e.clientX - r.left) / r.width - 0.5,
    y = (e.clientY - r.top) / r.height - 0.5;
  c.classList.add('t');
  c.style.transform = `perspective(700px) rotateX(${-y * 8}deg) rotateY(${x * 8}deg)`;
});

/* ==========================================================
   8. RENDERIZAÇÃO (HTML gerado)
   ========================================================== */

// Tela de cadastro (antes de iniciar): jogadores, rodadas e minutos por rodada.
function setup() {
  const n = S.players.length;
  // Sugestão de rodadas: ceil(log2(nº de jogadores)), no mínimo 1
  const auto = Math.max(1, Math.ceil(Math.log2(Math.max(n, 2))));

  // Seletor de cor de mana do formulário de cadastro
  const manaPicker = K.map(
    (c) => `
      <button class="orb pk${c == nc ? ' sel' : ''}" data-c="${c}"
        style="--c:${M[c][0]}" title="${M[c][1]}" onclick="pick('${c}')">${c}</button>`,
  ).join('');

  // Card de um jogador cadastrado: foto, cor, apelido, deck e ações (foto, minha mesa, remover)
  const playerCard = (p) => `
    <div class="card pr tilt">
      ${p.im ? ava(p, 1) : ''}
      <button class="orb" style="--c:${M[p.c][0]}" title="Trocar cor"
        onclick="cyc(${p.id}, this)">${p.c}</button>
      <div class="fields">
        <input value="${esc(p.name)}" oninput="P(${p.id}).name = this.value; save()">
        <input value="${esc(p.deck)}" placeholder="Deck"
          oninput="P(${p.id}).deck = this.value; save()">
      </div>
      <div class="col">
        <button onclick="av(${p.id})" title="Foto">📷</button>
        <button class="${p.me ? 'on' : ''}" onclick="me(${p.id})"
          title="Esta mesa é minha: fica destacada">★</button>
        <button onclick="del(${p.id})" title="Remover" aria-label="Remover">✕</button>
      </div>
    </div>`;

  // Estado vazio: leque de cartas e orientação
  const empty = `
    <div class="empty">
      <div class="stk"><i></i><i></i><i></i></div>
      <p class="mute">Nenhum jogador ainda. Adicione pelo menos 2 para montar a primeira rodada.</p>
    </div>`;

  return `
    <section class="card">
      <h2>Jogadores</h2>

      <div class="row wrap-row">
        <input id="pn" class="grow" placeholder="Apelido do jogador"
          onkeydown="event.key == 'Enter' && add()">
        <input id="pd" class="grow" placeholder="Deck (opcional)"
          onkeydown="event.key == 'Enter' && add()">
        <span class="row">${manaPicker}</span>
        <button onclick="up((d) => { nim = d; this.textContent = '✓'; })" title="Foto do jogador">📷</button>
        <button class="pri" onclick="add()">Adicionar</button>
      </div>

      <div id="pl">${S.players.map(playerCard).join('')}</div>
      ${n ? '' : empty}
    </section>

    <section class="card row setup-actions">
      <label class="row">
        Rodadas
        <input id="rd" class="num" type="number" min="1" max="12"
          value="${S.rounds || ''}" placeholder="${auto}"
          oninput="S.rounds = +this.value || 0; save()">
      </label>
      <label class="row">
        Minutos
        <input class="num" type="number" min="5" max="120" value="${S.min || 50}"
          oninput="S.min = +this.value || 50; save()">
      </label>
      <span class="row">
        <button onclick="demo()">Exemplo</button>
        <button class="pri" ${n < 2 ? 'disabled' : ''} onclick="start()">Iniciar torneio</button>
      </span>
    </section>`;
}

// Tela do torneio: rodada atual, mesas, pódio, classificação e timer.
function play() {
  const round = S.rs[S.cur]; // mesas da rodada exibida
  const allDone = round.every((m) => m.r); // todos os resultados lançados?
  const isLast = S.cur == S.rs.length - 1; // está na rodada mais recente?
  const st = stand(); // classificação atual
  const badges = bd(st); // badges de cada jogador
  const anyResult = S.rs.some((r) => r.some((m) => m.r));
  const medals = ['🥇', '🥈', '🥉'];

  // ---------- Mesas ----------

  // Um lado da mesa: avatar, apelido e deck (w = venceu, l = perdeu)
  const fighter = (id, w, l) => {
    const p = P(id);
    return `
      <div class="fg${w ? ' w' : l ? ' l' : ''}" style="--c:${M[p.c][0]}">
        ${ava(p)}
        <b>${esc(p.name)}</b>
        <small>${esc(p.deck || M[p.c][1])}</small>
        ${w ? '<i class="cr">👑</i>' : ''}
      </div>`;
  };

  // Botões de placar da mesa i; o botão do resultado lançado fica ativo
  const scoreButtons = (m, i) =>
    SC.map(([v, a, b, t], k) => {
      const active = m.r == v && m.ga == a && m.gb == b;
      return `<button class="${active ? 'on' : ''}" onclick="res(${i}, ${k}, event)">${t}</button>`;
    }).join('');

  // Card da mesa i. A mesa do jogador marcado com ★ ganha borda dourada.
  const matchCard = (m, i) => {
    const mine = [m.a, m.b].some((id) => id != null && P(id).me);
    const cls = `card m${mine ? ' mine' : ''}`;

    // BYE: sem adversário, o jogador vence automaticamente
    if (m.b == null) {
      return `
        <div class="${cls}" data-m="${i}" style="--i:${i}">
          <div class="duel solo">${fighter(m.a, 1)}</div>
          <div class="vs">bye: vitória automática</div>
        </div>`;
    }

    return `
      <div class="${cls} tilt" data-m="${i}" style="--i:${i}">
        <div class="duel">
          ${fighter(m.a, m.r == 'a', m.r == 'b')}
          <span class="vs">vs</span>
          ${fighter(m.b, m.r == 'b', m.r == 'a')}
        </div>
        <div class="sc">${scoreButtons(m, i)}</div>
      </div>`;
  };

  // ---------- Pódio ----------

  // Degrau do pódio para a posição i (0 = campeão)
  const podiumStep = (i) => `
    <div class="pd p${i} tilt" style="--c:${M[st[i].p.c][0]}">
      ${ava(st[i].p)}
      <b>${esc(st[i].p.name)}</b>
      <div class="bl"><span>${medals[i]}</span><small>${st[i].pts} pts</small></div>
    </div>`;

  // Ordem visual 2º, 1º, 3º; só aparece com 3+ jogadores e pelo menos um resultado
  const podium =
    st.length > 2 && anyResult
      ? `<div class="podium">${[1, 0, 2].map(podiumStep).join('')}</div>`
      : '';

  // ---------- Tabela de classificação ----------

  // Barra de progresso com percentual (OMW e GW)
  const bar = (v, color) =>
    `<span class="br"><i style="width:${v * 100}%;background:${color}"></i></span>` +
    `<small>${Math.round(v * 100)}%</small>`;

  // Linha do jogador x na posição i; `rose` marca quem subiu desde a última renderização
  const row = (x, i) => {
    const rose = pr[x.p.id] != null && i < pr[x.p.id];
    const tags = badges[x.p.id].map((b) => `<small class="bd">${b}</small>`).join('');
    return `
      <tr${rose ? ' class="up"' : ''}>
        <td class="rk">${i < 3 ? medals[i] : i + 1}${rose ? '<small class="ar">▲</small>' : ''}</td>
        <td>
          <div class="row">${ava(x.p, 1)}<span>${esc(x.p.name)}${tags}</span></div>
        </td>
        <td><b>${x.pts}</b></td>
        <td>${x.w}-${x.d}-${x.l}</td>
        <td>${bar(x.omw, 'var(--ac)')}</td>
        <td>${bar(x.gwp, 'var(--gold)')}</td>
      </tr>`;
  };
  const rows = st.map(row).join('');

  // Guarda as posições atuais para detectar quem sobe na próxima renderização
  pr = {};
  st.forEach((x, i) => (pr[x.p.id] = i));

  // ---------- Timer, campeão e navegação ----------

  // Timer circular da rodada atual (o arco e a cor são atualizados por tick())
  const timer =
    !S.done && isLast && S.te
      ? `
    <div class="tm" onclick="tg()" title="Toque para pausar ou retomar">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="27" fill="none" stroke="var(--line)" stroke-width="6" />
        <circle id="rg" cx="32" cy="32" r="27" fill="none" stroke-width="6"
          stroke-linecap="round" stroke-dasharray="170" transform="rotate(-90 32 32)" />
      </svg>
      <span id="tt"></span>
    </div>`
      : '';

  // Card do campeão (bom para tirar print): aparece quando o torneio termina
  const champion = S.done
    ? `
    <section class="card champ">
      <div class="t">🏆</div>
      <h2>${esc(st[0].p.name)}</h2>
      <p>${S.grp ? esc(S.grp) + ': ' : ''}campeão de ${esc(S.name)}</p>
      ${podium}
      <div class="row center">
        <button class="pri" onclick="shr(this)">Compartilhar</button>
        <button onclick="confetti(90)">Comemorar</button>
      </div>
    </section>`
    : '';

  // Avançar: só na rodada mais recente e depois de lançar todos os resultados
  const nextBtn =
    S.done || !isLast
      ? ''
      : `<button class="pri" ${allDone ? '' : 'disabled'} onclick="next()">${
          S.rs.length >= S.rounds ? 'Finalizar torneio' : 'Próxima rodada'
        }</button>`;

  // Abas R1, R2, ... para rever rodadas anteriores
  const tabs = S.rs
    .map(
      (_, i) =>
        `<button class="${i == S.cur ? 'on' : ''}" onclick="S.cur = ${i}; render(1)">R${i + 1}</button>`,
    )
    .join('');

  // Progresso da rodada (% de mesas com resultado)
  const progress = (round.filter((m) => m.r).length / round.length) * 100;

  return `
    ${champion}

    <section>
      <div class="row round-head">
        <div class="row round-title">
          <h2>Rodada ${S.cur + 1} de ${S.rounds}</h2>
          ${timer}
        </div>
        <div class="tabs">${tabs}</div>
      </div>
      <div class="bar"><i style="width:${progress}%"></i></div>
      <div class="mg">${round.map(matchCard).join('')}</div>
      <div class="row end">${nextBtn}</div>
    </section>

    <section class="card standings">
      <h2>Classificação</h2>
      ${S.done ? '' : podium}
      <div class="scroll-x">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Jogador</th>
              <th>Pts</th>
              <th>V-E-D</th>
              <th title="Média de vitórias dos oponentes">OMW</th>
              <th title="Vitórias em games">GW</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="mute">
        Vitória vale 3 pontos, empate 1 e bye conta como vitória.
        Desempate por OMW e depois por GW.
      </p>
    </section>

    <div class="row footer-row">
      <button onclick="reset(this)">Novo torneio</button>
    </div>`;
}

// Redesenha a tela. d = true anima a entrada das mesas.
function render(d) {
  const a = $('#app');
  a.className = d ? 'deal' : '';
  a.innerHTML = S.rs.length ? play() : setup();
  tick();
}

/* ==========================================================
   9. INICIALIZAÇÃO
   ========================================================== */

// Roda de mana do cabeçalho (substituída pelo logo, se houver).
$('.wh').innerHTML = K.map((c, i) => `<i style="--k:${i};--c:${M[c][0]}"></i>`).join('');

// Preenche o cabeçalho com os valores salvos e desenha a tela.
$('#tn').value = S.name;

$('#gn').value = S.grp || '';

logo();

render(1);

setInterval(tick, 500);
