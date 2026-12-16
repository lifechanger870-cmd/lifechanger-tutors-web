/* Subject artwork for LifeChanger Tutors course cards — drawn scenes, no external images. */
window.subjectArt = (function () {
  const HW = "font-family=\"Caveat,'Comic Sans MS',cursive\"";
  const SANS = "font-family=\"'Plus Jakarta Sans',Inter,sans-serif\"";
  let n = 0;
  const pencil = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})" filter="url(#sh${n})"><rect x="0" y="-9" width="150" height="18" rx="2" fill="#F6C543"/><rect x="0" y="-9" width="150" height="6" fill="#FFD966"/><rect x="-14" y="-9" width="16" height="18" rx="3" fill="#E58A9B"/><rect x="0" y="-9" width="10" height="18" fill="#B8BEC8"/><path d="M150 -9 L178 0 L150 9Z" fill="#F2D3A6"/><path d="M168 -3.3 L178 0 L168 3.3Z" fill="#2B2B2B"/></g>`;
  const grid = (c, s = 22) => { let g = ''; for (let i = 0; i < 400; i += s) g += `<path d="M${i} 0V230" stroke="${c}"/>`; for (let j = 0; j < 230; j += s) g += `<path d="M0 ${j}H400" stroke="${c}"/>`; return g };
  const tile = (x, y, sym, num, c) => `<g transform="translate(${x} ${y})" filter="url(#sh${n})"><rect width="44" height="48" rx="6" fill="${c}"/><text x="5" y="12" font-size="9" fill="#fff" ${SANS} opacity=".85">${num}</text><text x="22" y="36" text-anchor="middle" font-size="20" font-weight="800" fill="#fff" ${SANS}>${sym}</text></g>`;
  const scenes = {
    math: () => `<rect width="400" height="230" fill="#EAF5F1"/>${grid('#CFE6DE')}<path d="M70 0V230" stroke="#E7A6A6" stroke-width="1.5"/>
      <g ${HW} fill="#1E2A3A"><text x="92" y="48" font-size="30">3x² + 9x − 2 = 0</text><text x="92" y="98" font-size="28">x = −9 ± √(81 + 24)</text><path d="M150 106H300" stroke="#1E2A3A" stroke-width="2"/><text x="208" y="134" font-size="28">6</text><text x="92" y="190" font-size="30">x ≈ 0.21 , −3.21</text></g>${pencil(250, 200, -32)}`,
    english: () => `<rect width="400" height="230" fill="#F3ECE3"/><rect y="168" width="400" height="62" fill="#E6D8C6"/>
      <g filter="url(#sh${n})"><path d="M200 60 Q140 40 70 48 V196 Q140 188 200 206Z" fill="#fff"/><path d="M200 60 Q260 40 330 48 V196 Q260 188 200 206Z" fill="#FBFAF7"/></g><path d="M200 60V206" stroke="#D9D2C6" stroke-width="2"/>
      <g stroke="#B9C2CE" stroke-width="3" stroke-linecap="round">${[0,1,2,3,4,5,6].map(i=>`<path d="M88 ${78+i*16} H${180-(i%3)*12}"/><path d="M218 ${78+i*16} H${312-(i%2)*18}"/>`).join('')}</g>
      <text x="96" y="70" font-size="13" font-weight="800" fill="#0875D1" ${SANS}>Chapter 4</text><text x="300" y="38" font-size="54" font-weight="800" fill="#001D57" ${SANS} opacity=".9">Aa</text>
      <g transform="translate(300 150) rotate(28)" filter="url(#sh${n})"><rect width="12" height="96" rx="6" fill="#001D57"/><path d="M0 96 L6 116 L12 96Z" fill="#C9A227"/></g>`,
    physics: () => `<rect width="400" height="230" fill="#24453A"/><rect x="8" y="8" width="384" height="214" fill="none" stroke="#8A6A43" stroke-width="10"/>
      <g ${HW} fill="#F4F1E8"><text x="34" y="64" font-size="40">F = m × a</text><text x="34" y="112" font-size="26">v = u + at</text><text x="34" y="150" font-size="26">s = ut + ½at²</text></g>
      <g stroke="#F4F1E8" stroke-width="2.5" fill="none" stroke-linecap="round"><path d="M232 190 L372 190 L372 100Z"/><rect x="292" y="128" width="34" height="26" transform="rotate(-32 309 141)"/><path d="M316 120 l-34 -2 m34 2 l-12 -12"/><path d="M308 158 v34 m0 0 l-6 -10 m6 10 l6 -10"/></g>
      <text x="318" y="208" font-size="16" fill="#F4F1E8" ${HW}>mg</text><rect x="30" y="196" width="60" height="7" rx="3" fill="#F4F1E8" opacity=".8"/>`,
    chem: () => `<rect width="400" height="230" fill="#FFFFFF"/>
      <g filter="url(#sh${n})"><path d="M78 40 h36 v52 l42 92 q6 16 -12 16 h-96 q-18 0 -12 -16 l42 -92z" fill="#EAF4FB" stroke="#9FB7CC" stroke-width="3"/><path d="M58 150 h112 l12 28 q6 16 -12 16 h-112 q-18 0 -12 -16z" fill="#60C000" opacity=".85"/></g>
      <circle cx="96" cy="168" r="5" fill="#fff" opacity=".8"/><circle cx="118" cy="178" r="3" fill="#fff" opacity=".8"/>
      <g stroke="#7A8CA3" stroke-width="5"><path d="M210 66 L250 46 M250 46 L290 66 M250 46 L250 18"/></g><circle cx="250" cy="46" r="15" fill="#3D4B5C"/><circle cx="210" cy="66" r="11" fill="#E53935"/><circle cx="290" cy="66" r="11" fill="#E53935"/><circle cx="250" cy="18" r="9" fill="#D9DEE5"/>
      ${tile(214,118,'Na',11,'#0875D1')}${tile(262,118,'Ca',20,'#3A7D00')}${tile(310,118,'Fe',26,'#C0392B')}${tile(238,170,'Cl',17,'#8E44AD')}${tile(286,170,'O',8,'#E67E22')}${tile(334,170,'H',1,'#001D57')}`,
    science: () => `<rect width="400" height="230" fill="#EFF7EA"/><circle cx="320" cy="60" r="80" fill="#DDEFD0"/>
      <g filter="url(#sh${n})"><rect x="60" y="40" width="34" height="150" rx="17" fill="#EAF4FB" stroke="#9FB7CC" stroke-width="3"/><rect x="63" y="110" width="28" height="77" rx="14" fill="#0875D1" opacity=".8"/>
      <rect x="112" y="60" width="34" height="130" rx="17" fill="#EAF4FB" stroke="#9FB7CC" stroke-width="3"/><rect x="115" y="130" width="28" height="57" rx="14" fill="#60C000" opacity=".85"/></g>
      <path d="M250 190 Q246 120 300 90 Q352 70 352 40 Q372 110 320 150 Q290 172 250 190Z" fill="#3A7D00"/><path d="M252 188 Q290 140 344 56" stroke="#DDEFD0" stroke-width="3" fill="none"/>
      <g transform="translate(200 130)" stroke="#001D57" stroke-width="3" fill="none"><ellipse rx="40" ry="14"/><ellipse rx="40" ry="14" transform="rotate(60)"/><ellipse rx="40" ry="14" transform="rotate(-60)"/></g><circle cx="200" cy="130" r="7" fill="#001D57"/>`,
    digital: () => `<rect width="400" height="230" fill="#E8EEF6"/>
      <g filter="url(#sh${n})"><rect x="70" y="30" width="260" height="160" rx="12" fill="#0E1726"/><path d="M40 190 h320 l-14 16 h-292z" fill="#B8C2D0"/></g><rect x="84" y="44" width="232" height="132" rx="4" fill="#111C30"/>
      <g ${SANS} font-size="13" font-weight="600"><text x="96" y="70" fill="#7CC0FF">function</text><text x="168" y="70" fill="#fff">greet(name) {</text><text x="112" y="92" fill="#8BE03A">return</text><text x="164" y="92" fill="#F6C543">"Hello, " + name;</text><text x="96" y="114" fill="#fff">}</text><text x="96" y="140" fill="#9AA6B8">// LifeChanger Tutors</text></g><rect x="96" y="152" width="8" height="14" fill="#8BE03A"/>`,
    accounts: () => `<rect width="400" height="230" fill="#EEF2F7"/>
      <g filter="url(#sh${n})"><rect x="170" y="20" width="210" height="200" fill="#fff"/></g>${[0,1,2,3,4,5,6,7].map(i=>`<path d="M178 ${48+i*21}H372" stroke="#D5DEEA"/>`).join('')}<path d="M300 28V212" stroke="#E7A6A6"/>
      <g font-family="ui-monospace,Menlo,monospace" font-size="13" fill="#34465E">${['1,240.00','3,542.55','1,352.14','2,100.36','854.94','9,089.99'].map((v,i)=>`<text x="190" y="${66+i*21}">${['Sales','Purchases','Wages','Rent','Carriage','Total'][i]}</text><text x="366" y="${66+i*21}" text-anchor="end">${v}</text>`).join('')}</g>
      <g filter="url(#sh${n})" transform="rotate(-10 100 120)"><rect x="34" y="34" width="132" height="176" rx="14" fill="#5A6B82"/><rect x="48" y="48" width="104" height="34" rx="5" fill="#C7D6C2"/><text x="144" y="72" text-anchor="end" font-size="18" font-family="ui-monospace,Menlo,monospace" fill="#1E2A3A">9089.99</text>
      ${[0,1,2,3].map(r=>[0,1,2,3].map(c=>`<rect x="${48+c*27}" y="${94+r*28}" width="21" height="21" rx="5" fill="${c===3?'#0875D1':'#DDE4EE'}"/>`).join('')).join('')}</g>`,
    lit: () => `<rect width="400" height="230" fill="#F4EEE6"/><rect y="186" width="400" height="44" fill="#E3D3BE"/>
      <g filter="url(#sh${n})">${[['#001D57',34,120],['#0875D1',26,140],['#3A7D00',30,110],['#C0392B',22,150],['#E6B34A',30,128],['#5A6B82',24,116]].map((b,i,a)=>{const x=60+a.slice(0,i).reduce((s,q)=>s+q[1]+4,0);return `<rect x="${x}" y="${186-b[2]}" width="${b[1]}" height="${b[2]}" rx="3" fill="${b[0]}"/><rect x="${x+4}" y="${196-b[2]}" width="${b[1]-8}" height="4" fill="#fff" opacity=".5"/>`}).join('')}</g>
      <text x="262" y="110" font-size="90" font-weight="800" fill="#001D57" ${SANS} opacity=".9">“</text><g ${HW} fill="#34465E" font-size="24"><text x="262" y="128">Things Fall</text><text x="262" y="156">Apart …</text></g>`,
    reason: () => `<rect width="400" height="230" fill="#EAF2FB"/>
      ${['▲','■','●','▲','■','?'].map((s,i)=>`<g filter="url(#sh${n})"><rect x="${28+i*60}" y="70" width="50" height="50" rx="12" fill="${s==='?'?'#60C000':'#fff'}"/></g><text x="${53+i*60}" y="105" text-anchor="middle" font-size="26" fill="${s==='?'?'#001D57':['#0875D1','#001D57','#3A7D00'][i%3]}" font-weight="800">${s}</text>`).join('')}
      <g ${HW} fill="#34465E" font-size="28"><text x="40" y="170">2, 4, 8, 16, __</text><text x="250" y="200" fill="#3A7D00">32 ✓</text></g>`,
    graph: (eq) => `<rect width="400" height="230" fill="#F7FAFC"/>${grid('#E1E8F0',20)}<path d="M40 0V230M0 190H400" stroke="#5A6B82" stroke-width="2"/>
      <path d="M40 186 C120 186 140 40 200 40 C260 40 280 186 360 186" fill="none" stroke="#0875D1" stroke-width="4"/>
      <path d="M40 150 Q120 60 200 120 T360 70" fill="none" stroke="#60C000" stroke-width="4"/>
      <text x="60" y="36" font-size="28" fill="#001D57" ${HW}>${eq}</text>${pencil(240, 214, -22)}`,
    exam: (title) => `<rect width="400" height="230" fill="#E9EEF5"/>
      <g filter="url(#sh${n})" transform="rotate(-4 200 115)"><rect x="80" y="14" width="240" height="210" rx="6" fill="#fff"/><rect x="80" y="14" width="240" height="36" rx="6" fill="#001D57"/><text x="96" y="38" font-size="15" font-weight="800" fill="#fff" ${SANS}>${title} · ANSWER SHEET</text>
      ${[0,1,2,3,4,5].map(r=>`<text x="96" y="${80+r*24}" font-size="11" fill="#5A6B82" ${SANS}>${r+1}.</text>`+['A','B','C','D'].map((l,c)=>`<circle cx="${130+c*34}" cy="${76+r*24}" r="8" fill="${[1,3,0,2,1,3][r]===c?'#1E2A3A':'#fff'}" stroke="#8C9BB0" stroke-width="1.5"/>`).join('')).join('')}</g>${pencil(250, 196, -28)}`
  };
  const KIND = {'Mathematics':['math'],'English Language':['english'],'Physics':['physics'],'Chemistry':['chem'],'Basic Science':['science'],'Science Stream Package':['chem'],'Digital Technology':['digital'],'Financial Accounting':['accounts'],'Literature in English':['lit'],'Verbal & Quantitative Reasoning':['reason'],'Verbal Reasoning':['reason'],'Quantitative Reasoning':['reason'],'Social Studies':['lit'],'Biology':['science'],'Economics':['graph','P = f(Q)'],'Commerce':['accounts'],'Government':['lit'],'Christian Religious Studies':['lit'],'General Mathematics':['graph','f(x) = x² − 4'],'General Physics':['physics'],'General Chemistry':['chem'],'Further Mathematics':['graph','y = sin x + cos x'],'Calculus':['graph','∫ f(x) dx'],'Statistics':['graph','x̄ = Σx ÷ n'],'Differential Equations':['graph','dy/dx = ky'],'JAMB UTME Preparation':['exam','JAMB'],'WAEC / NECO Revision':['exam','WAEC'],'IJMB Foundation':['exam','IJMB'],'Business & Commerce':['accounts'],'Sciences':['science'],'Arts & Humanities':['lit'],'University Mathematics':['graph','dy/dx = ky'],'Exam Preparation':['exam','JAMB']};
  return function (title) {
    n++;
    const [k, arg] = KIND[title] || ['math'];
    return `<svg viewBox="0 0 400 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><filter id="sh${n}" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#001D57" flood-opacity=".22"/></filter></defs>${scenes[k](arg)}</svg>`;
  };
})();
