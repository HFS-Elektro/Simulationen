/* HFS-Simulationen – realistische Grafik für die 3D-Modelle ("Version 2", 24.12.2026)
   Wird vom Build nur in Apps mit "basis" (apps.json) direkt HINTER three.js eingefügt und klinkt sich in THREE ein,
   bevor das Modell gebaut wird. Physik, Texte und Bedienung der App bleiben unverändert.
   Enthält: Studiolicht (Umgebungsbild aus Softboxen), Schatten, Filmkurve, Oberflächen je Werkstoff,
   gerundete Kanten, feinere Rundungen, sparsamer Betrieb auf langsamen Geräten.
   Läuft mit three r128 und r147. Farben bleiben sRGB-Hexwerte: Umrechnung passiert im Shader (LIN). */
(function () {
  'use strict';
  var T = window.THREE; if (!T || T.HFS) return;
  var id = ((document.querySelector('meta[name="hfs-app"]') || {}).content || '').split('|')[0].replace(/-real$/, '');
  var CFG = Object.assign({ boden: true, schluessel: 1.9, fuell: 0.5, belichtung: 0.8, umgebung: 0.66, schatten: true, ao: 1 }, {
    'draht-widerstand': { boden: false, belichtung: 0.95, umgebung: 0.5, schatten: false, ao: 0 }
  }[id] || {});
  var klein = Math.min(screen.width, screen.height) < 700 && !!(window.matchMedia && matchMedia('(pointer:coarse)').matches);   // Handy
  var H = T.HFS = { cfg: CFG, id: id };

  /* ---------- Farben: Hexwerte sind sRGB, gerechnet wird linear ---------- */
  var LIN = 'vec3 hfsLin(vec3 c){return pow(max(c,vec3(0.)),vec3(2.2));}\n';
  ['standard', 'physical', 'basic', 'lambert', 'phong', 'sprite', 'points', 'dashed'].forEach(function (k) {
    var L = T.ShaderLib[k]; if (!L) return;
    var f = L.fragmentShader;
    f = f.replace('vec4( diffuse, opacity )', 'vec4( hfsLin( diffuse ), opacity )').replace('totalEmissiveRadiance = emissive;', 'totalEmissiveRadiance = hfsLin( emissive );');
    f = f.replace('#include <color_fragment>', '#if defined( USE_COLOR_ALPHA )\n diffuseColor *= vec4( hfsLin( vColor.rgb ), vColor.a );\n#elif defined( USE_COLOR )\n diffuseColor.rgb *= hfsLin( vColor );\n#endif');
    L.fragmentShader = LIN + f;
  });
  var CT = T.CanvasTexture;
  T.CanvasTexture = function (c) { var t = new CT(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t; };

  /* ---------- Werkstoffe ---------- */
  var uF = { value: 0.02 };   // 1 / Modellradius – Körnung passt sich der Modellgröße an
  var NOISE = [
    'uniform float hfsF; varying vec3 vHfsP;',
    'float hfsH(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}',
    'float hfsN(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(hfsH(i),hfsH(i+vec3(1,0,0)),f.x),mix(hfsH(i+vec3(0,1,0)),hfsH(i+vec3(1,1,0)),f.x),f.y),mix(mix(hfsH(i+vec3(0,0,1)),hfsH(i+vec3(1,0,1)),f.x),mix(hfsH(i+vec3(0,1,1)),hfsH(i+vec3(1,1,1)),f.x),f.y),f.z);}',
    'float hfsFade(vec3 p){vec3 w=fwidth(p);return 1.-smoothstep(.35,1.1,max(w.x,max(w.y,w.z)));}',
    'vec3 hfsBump(vec3 N,vec3 P,float h){vec3 a=dFdx(P),b=dFdy(P),r1=cross(b,N),r2=cross(N,a);float d=dot(a,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*N-g);}'
  ].join('\n') + '\n';
  // je Werkstoff: ro = Einfluss auf Rauheit/Farbe, be = Relief (Höhe in Modellradien)
  var STOFF = {
    metall: { ro: 'float a=hfsN(q*7.),b=hfsN(q*vec3(18.,420.,420.));roughnessFactor=clamp(roughnessFactor+(a-.5)*.12+(b-.5)*.14*hfsFade(q*420.),.05,1.);diffuseColor.rgb*=.95+.08*a;', be: '' },
    kupfer: { ro: 'float a=hfsN(q*11.),b=hfsN(q*46.);roughnessFactor=clamp(roughnessFactor+(a-.5)*.22+(b-.5)*.1,.06,1.);diffuseColor.rgb*=mix(vec3(.8,.72,.7),vec3(1.06),smoothstep(.1,.75,a*.7+b*.3));', be: '' },
    guss: { ro: 'float a=hfsN(q*14.);roughnessFactor=clamp(roughnessFactor+(a-.5)*.2,.1,1.);diffuseColor.rgb*=.88+.2*a;', be: 'hfsN(q*150.)*.0006*hfsFade(q*150.)' },
    kunststoff: { ro: 'float a=hfsN(q*7.);diffuseColor.rgb*=.965+.06*a;', be: 'hfsN(q*230.)*.00022*hfsFade(q*230.)' },
    pvc: { ro: 'float a=hfsN(q*18.);roughnessFactor=clamp(roughnessFactor+(a-.5)*.12,.1,1.);', be: '' },
    keramik: { ro: 'float a=hfsN(q*5.),b=hfsN(q*120.);diffuseColor.rgb*=.965+.05*a;diffuseColor.rgb*=1.-.1*smoothstep(.86,.95,b)*hfsFade(q*120.);', be: 'hfsN(q*8.)*.0006' },
    lamelle: { ro: 'float z=q.z*85.,w=fwidth(z);float l=w<1e-3?1.:mix(.8,mix(.42,1.,smoothstep(.0,.4,abs(fract(z)-.5)*2.)),1.-smoothstep(.25,.7,w));float a=hfsN(q*9.);diffuseColor.rgb*=l*(.93+.1*a);roughnessFactor=clamp(roughnessFactor+(a-.5)*.15,.08,1.);', be: '' },
    lamelleY: { ro: 'float z=q.y*85.,w=fwidth(z);float l=w<1e-3?1.:mix(.8,mix(.42,1.,smoothstep(.0,.4,abs(fract(z)-.5)*2.)),1.-smoothstep(.25,.7,w));float a=hfsN(q*9.);diffuseColor.rgb*=l*(.93+.1*a);roughnessFactor=clamp(roughnessFactor+(a-.5)*.15,.08,1.);', be: '' },
    holz: { ro: 'float a=hfsN(q*vec3(1.6,26.,26.)),b=hfsN(q*vec3(7.,190.,190.));diffuseColor.rgb*=mix(vec3(.55,.46,.38),vec3(1.12),smoothstep(.15,.8,a*.65+b*.35));roughnessFactor=clamp(roughnessFactor+(b-.5)*.2,.1,1.);', be: '' },
    litze: { uv: 1, ro: 'float s=abs(sin(vUv.x*150.+vUv.y*12.566)),t=abs(sin(vUv.x*150.-vUv.y*12.566));float l=max(s,t)*step(.5,fract(vUv.x*24.))+min(s,t)*step(fract(vUv.x*24.),.5);diffuseColor.rgb*=.45+.65*l;roughnessFactor=.42;', be: '' },
    // Wicklung: Drahtlagen entlang der Spulenachse (Drahtabstand 0,62 Modelleinheiten = mm)
    wicklungX: { ro: 'float w=vHfsP.x/.62,s=abs(sin(3.14159*w));float k=1.-smoothstep(.4,1.,fwidth(w));diffuseColor.rgb*=mix(.8,.38+.7*s,k);', be: 'abs(sin(3.14159*vHfsP.x/.62))*.0035*(1.-smoothstep(.3,.8,fwidth(vHfsP.x/.62)))' },
    wicklungY: { ro: 'float w=vHfsP.y/.62,s=abs(sin(3.14159*w));float k=1.-smoothstep(.4,1.,fwidth(w));diffuseColor.rgb*=mix(.8,.38+.7*s,k);', be: 'abs(sin(3.14159*vHfsP.y/.62))*.0035*(1.-smoothstep(.3,.8,fwidth(vHfsP.y/.62)))' },
    sand: { ro: 'float b=hfsN(q*150.),c=hfsN(q*75.+9.);diffuseColor.rgb*=.72+.3*b+.26*c;roughnessFactor=1.;', be: '(hfsN(q*150.)+hfsN(q*75.))*.0035*hfsFade(q*150.)' },
    haut: { ro: 'float a=hfsN(q*20.);diffuseColor.rgb*=mix(vec3(.96,.9,.88),vec3(1.03),a);', be: 'hfsN(q*160.)*.0009*hfsFade(q*160.)' }
  };
  function stoff(m, k) {
    m.hfsStoff = k; var s = STOFF[k]; if (!s) return m;
    if (s.uv) m.defines = Object.assign({}, m.defines, { USE_UV: '' });
    m.onBeforeCompile = function (sh) {
      sh.uniforms.hfsF = uF;
      sh.vertexShader = 'varying vec3 vHfsP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHfsP=position;');
      sh.fragmentShader = NOISE + sh.fragmentShader
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n vec3 q=vHfsP*hfsF; {' + s.ro + '}')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (s.be ? ' normal=hfsBump(normal,-vViewPosition,(' + s.be + ')/hfsF);\n' : ''));
    };
    m.customProgramCacheKey = function () { return 'hfs-' + k; };
    return m;
  }
  H.stoff = stoff;
  var MSM = T.MeshStandardMaterial, MPM = T.MeshPhysicalMaterial, klon = MSM.prototype.clone;
  // clone() kopiert weder onBeforeCompile noch den Werkstoff → nachtragen (reg() in den Apps klont jedes Material)
  MSM.prototype.clone = function () { var m = klon.call(this); if (this.hfsStoff) stoff(m, this.hfsStoff); return m; };

  var KERAMIK = { F1EFE8: 1, F4F1E6: 1, DADDDF: 1, '7A3E22': 1, '8A4B2A': 1, CFC6AE: 1 };
  var PVC = { '6E4A2C': 1, '2F5E9E': 1, '2B2E31': 1, '8C86A8': 1 };
  var SPEZIAL = {
    E7DCC0: ['sand', { roughness: 1 }], E0B293: ['haut', { roughness: 0.55 }],
    '2C66B0': ['kunststoff', { roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 }],              // Epoxid-Umhüllung Varistor
    B5562E: ['kupfer', { color: 0xC4683A, metalness: 0.85, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.18 }], // Kupferlackdraht
    B36A3B: ['kupfer', { color: 0xD07C4C, metalness: 0.9, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.2 }],
    '7A3E29': ['pvc', { roughness: 0.75 }], '7E878D': ['guss', { color: 0x8E969B, metalness: 1, roughness: 0.42 }]
  };
  function neu(p) {
    p = Object.assign({}, p); var k = p.hfsStoff; delete p.hfsStoff;
    var c = new T.Color(p.color != null ? p.color : 0xffffff), hex = c.getHexString().toUpperCase(), me = p.metalness || 0, hsl = {};
    c.getHSL(hsl);
    if (!k && SPEZIAL[hex]) { k = SPEZIAL[hex][0]; Object.assign(p, SPEZIAL[hex][1]); }
    else if (!k && KERAMIK[hex]) { k = 'keramik'; p.clearcoat = 1; p.clearcoatRoughness = 0.06; p.roughness = Math.min(p.roughness == null ? 0.4 : p.roughness, 0.4); }
    else if (!k && PVC[hex]) { k = 'pvc'; p.roughness = 0.42; }
    else if (!k && me >= 0.35 && !(p.transparent && p.opacity < 0.9)) {
      p.metalness = 1;
      if (hsl.s > 0.3 && hsl.h < 0.085) { k = 'kupfer'; p.color = 0xE39A72; p.roughness = Math.max(0.2, (p.roughness || 0.4) * 0.78); }
      else if (hsl.s > 0.15 && hsl.h < 0.16) { k = 'metall'; p.color = 0xE2BE74; p.roughness = Math.max(0.2, (p.roughness || 0.4) * 0.8); }
      else { k = 'metall'; if (hsl.l < 0.95) p.color = c.clone().lerp(new T.Color(0xffffff), 0.22); p.roughness = Math.max(0.17, (p.roughness || 0.4) * 0.85); }
    }
    else if (!k) { k = 'kunststoff'; if (me) p.metalness = 0; p.roughness = p.roughness == null ? 0.5 : p.roughness * 0.9; }
    if (p.transparent && p.opacity < 0.3) { k = null; p.roughness = 0.08; p.metalness = 0; p.envMapIntensity = 1.5; }   // Klarsichtdeckel
    var m = p.clearcoat ? new MPM(p) : new MSM(p);
    return k ? stoff(m, k) : m;
  }
  T.MeshStandardMaterial = function (p) { return neu(p || {}); };
  T.MeshPhysicalMaterial = function (p) { return neu(p || {}); };
  var A0 = T.MeshBasicMaterial;
  // Leuchtendes (Stromteilchen, Beschriftung, Lichtbogen) behält exakt seine Farbe
  ['MeshBasicMaterial', 'SpriteMaterial', 'LineBasicMaterial', 'LineDashedMaterial'].forEach(function (n) {
    var A = T[n]; T[n] = function (p) { var m = new A(p); m.toneMapped = false; return m; };
  });

  /* ---------- Formen: Kanten brechen, Rundungen verfeinern ---------- */
  var Box = T.BoxGeometry, Cyl = T.CylinderGeometry, Ext = T.ExtrudeGeometry, Sph = T.SphereGeometry, Tor = T.TorusGeometry, Tub = T.TubeGeometry, Edg = T.EdgesGeometry;
  H.roh = { Box: Box, Cyl: Cyl, Ext: Ext, Sph: Sph, Tor: Tor, Tub: Tub };
  function rundBox(w, h, d, r) {
    var mi = Math.min(w, h, d), k = mi / Math.max(w, h, d) < 0.03 ? 1 : 2, n = 2 * k + 1;
    r = Math.min(r == null ? Math.min(mi * 0.12, Math.max(w, h, d) * 0.012) : r, mi * 0.499);
    var g = new Box(1, 1, 1, n, n, n), P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, hs = 0.5 / n, je = (n + 1) * (n + 1);
    var bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r;
    for (var i = 0; i < P.count; i++) {
      var x = P.getX(i), y = P.getY(i), z = P.getZ(i), sx = Math.sign(x), sy = Math.sign(y), sz = Math.sign(z);
      var nx = x - sx * hs, ny = y - sy * hs, nz = z - sz * hs, f = Math.floor(i / je);
      if (Math.abs(nx) < 1e-9) nx = 0; if (Math.abs(ny) < 1e-9) ny = 0; if (Math.abs(nz) < 1e-9) nz = 0;
      var l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      x = sx * bx + nx * r; y = sy * by + ny * r; z = sz * bz + nz * r;
      P.setXYZ(i, x, y, z); N.setXYZ(i, nx, ny, nz);
      var u = f === 0 ? 0.5 - z / d : f === 1 ? 0.5 + z / d : f === 5 ? 0.5 - x / w : 0.5 + x / w;
      U.setXY(i, u, f === 2 ? 0.5 - z / d : f === 3 ? 0.5 + z / d : 0.5 + y / h);
    }
    g.parameters = { width: w, height: h, depth: d }; g.computeBoundingSphere(); g.computeBoundingBox();
    g.hfsScharf = function () { return new Box(w, h, d); };
    return g;
  }
  H.rundBox = rundBox;
  T.BoxGeometry = function (w, h, d, a, b, c) {
    if ((a || 1) > 1 || (b || 1) > 1 || (c || 1) > 1 || !(w > 0 && h > 0 && d > 0)) return new Box(w, h, d, a, b, c);
    return rundBox(w, h, d);
  };
  T.EdgesGeometry = function (g, w) { return new Edg(g && g.hfsScharf ? g.hfsScharf() : g, w || 20); };

  /* Zylinder mit gebrochener Kante; Gruppen 0 Mantel, 1 oben, 2 unten wie im Original */
  T.CylinderGeometry = function (ro, ru, h, seg, hs, offen, a0, al) {
    ro = ro == null ? 1 : ro; ru = ru == null ? 1 : ru; h = h == null ? 1 : h; seg = seg || 8;
    var voll = al == null || Math.abs(al - 2 * Math.PI) < 1e-6;
    if (seg >= 12) seg = Math.max(seg, 40);
    if (seg < 12 || offen || !voll || (hs || 1) > 1 || ro < 1e-4 || ru < 1e-4 || h === 1 && Math.max(ro, ru) < 1) return new Cyl(ro, ru, h, seg, hs || 1, !!offen, a0 || 0, voll ? 2 * Math.PI : al);
    var c = Math.min(Math.min(ro, ru, h) * 0.1, Math.max(ro, ru, h) * 0.02), S = 3, pr = [], i, j, y = h / 2;
    var ne = Math.atan2(ru - ro, h);                                    // Neigung des Mantels
    for (i = 0; i <= S; i++) { var t = i / S * Math.PI / 2; pr.push([ro - c + c * Math.sin(t), y - c + c * Math.cos(t), Math.sin(t), Math.cos(t)]); }
    for (i = 0; i <= S; i++) { t = i / S * Math.PI / 2; pr.push([ru - c + c * Math.cos(t), -y + c - c * Math.sin(t), Math.cos(t), -Math.sin(t)]); }
    var pos = [], nor = [], uv = [], idx = [];
    for (i = 0; i < pr.length; i++) for (j = 0; j <= seg; j++) {
      var a = j / seg * 2 * Math.PI, s = Math.sin(a), k = Math.cos(a), p = pr[i], nr = p[2], ny = p[3];
      if (nr > 0.99) { nr = Math.cos(ne); ny = Math.sin(ne); }
      pos.push(p[0] * s, p[1], p[0] * k); nor.push(nr * s, ny, nr * k); uv.push(j / seg, p[1] / h + 0.5);
    }
    var W = seg + 1;
    for (i = 0; i < pr.length - 1; i++) for (j = 0; j < seg; j++) { var q = i * W + j; idx.push(q, q + W, q + 1, q + W, q + W + 1, q + 1); }
    var n0 = idx.length, g = new T.BufferGeometry(); g.addGroup(0, n0, 0);
    [[1, ro - c, y], [-1, ru - c, -y]].forEach(function (e, m) {
      var b = pos.length / 3; pos.push(0, e[2], 0); nor.push(0, e[0], 0); uv.push(0.5, 0.5);
      for (j = 0; j <= seg; j++) { a = j / seg * 2 * Math.PI; pos.push(e[1] * Math.sin(a), e[2], e[1] * Math.cos(a)); nor.push(0, e[0], 0); uv.push(0.5 + Math.cos(a) / 2, 0.5 + e[0] * Math.sin(a) / 2); }
      var st = idx.length; for (j = 0; j < seg; j++) e[0] > 0 ? idx.push(b, b + 1 + j, b + 2 + j) : idx.push(b, b + 2 + j, b + 1 + j);
      g.addGroup(st, idx.length - st, m + 1);
    });
    g.setIndex(idx); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere(); return g;
  };
  T.ExtrudeGeometry = function (sh, o) {
    o = Object.assign({}, o);
    if (o.bevelEnabled === false && !Array.isArray(sh) && o.depth > 0 && !o.hfsScharf) {
      var pts = sh.getPoints(), A = Math.abs(T.ShapeUtils.area(pts)), U = 0;
      for (var i = 0; i < pts.length; i++) { var a = pts[i], b = pts[(i + 1) % pts.length]; U += Math.hypot(a.x - b.x, a.y - b.y); }
      var f = Math.min(o.depth, 2 * A / U) * 0.085;
      if (f > 0) { var D = o.depth; Object.assign(o, { bevelEnabled: true, bevelThickness: f, bevelSize: f, bevelOffset: -f, bevelSegments: 2, depth: D - 2 * f }); var g = new Ext(sh, o); g.translate(0, 0, f); return g; }
    }
    return new Ext(sh, o);
  };
  T.SphereGeometry = function (r, a, b, c, d, e, f) { a = a || 32; b = b || 16; if (a >= 14) { a = Math.max(a, 40); b = Math.max(b, 28); } return new Sph(r, a, b, c || 0, d == null ? 2 * Math.PI : d, e || 0, f == null ? Math.PI : f); };
  T.TorusGeometry = function (r, t, a, b, c) { return new Tor(r, t, Math.max(a || 8, 16), Math.max(b || 6, 64), c == null ? 2 * Math.PI : c); };
  T.TubeGeometry = function (p, n, r, s, z) { return new Tub(p, n, r, s === 8 ? (n > 700 ? 10 : 14) : s, z); };

  /* abisoliertes Leiterende in x-Richtung (dir = ±1): n = 1 eindrähtig, sonst mehrdrähtig */
  H.leiterende = function (p, x, y, z, dir, r, n) {
    var m = new T.MeshStandardMaterial({ color: 0xC97D4C, metalness: 0.5, roughness: 0.4 }), L = r * 2.6, rc = r * 0.55, d = n > 1 ? rc / 2.6 : rc, orte = [[0, 0]];
    if (n > 1) [[6, 2], [12, 4]].forEach(function (k) { for (var i = 0; i < k[0]; i++) { var a = i / k[0] * 2 * Math.PI; orte.push([Math.cos(a) * d * k[1], Math.sin(a) * d * k[1]]); } });
    orte.forEach(function (o) { var g = new T.CylinderGeometry(d, d, L, 24); g.rotateZ(Math.PI / 2); var q = new T.Mesh(g, m); q.position.set(x + dir * L / 2, y + o[0], z + o[1]); q.raycast = function () {}; p.add(q); });
    var iso = new T.Mesh(new T.TorusGeometry(r * 0.78, r * 0.2, 16, 48), new T.MeshStandardMaterial({ color: 0xDCDDD8, roughness: 0.6 })); iso.scale.set(1, 1, 0.3); iso.rotation.y = Math.PI / 2; iso.position.set(x + dir * 0.02, y, z); iso.raycast = function () {}; p.add(iso);   // Schnittfläche der Isolierung
  };

  /* ---------- Licht ---------- */
  var HL = T.HemisphereLight, AL = T.AmbientLight, DL = T.DirectionalLight, lichter = [];
  T.HemisphereLight = function (a, b, i) { return new HL(a, b, (i == null ? 1 : i) * 0.12); };
  T.AmbientLight = function (a, i) { return new AL(a, (i == null ? 1 : i) * 0.1); };
  T.DirectionalLight = function (a, i) {
    var erst = !lichter.length, l = new DL(a, (i == null ? 1 : i) * (erst ? CFG.schluessel : CFG.fuell)); lichter.push(l);
    if (erst && CFG.schatten) { l.castShadow = true; l.shadow.mapSize.set(klein ? 1024 : 2048, klein ? 1024 : 2048); l.shadow.radius = 3; }
    return l;
  };
  /* Umgebungsbild: heller Raum mit Softboxen – gibt Metall und Glasur ihre Spiegelungen */
  function studio(r) {
    var s = new T.Scene(), hell = function (v) { return Math.pow(v * CFG.umgebung, 1 / 2.2); };
    var g = new Sph(50, 32, 24), n = g.attributes.position, c = [];
    for (var i = 0; i < n.count; i++) { var y = n.getY(i) / 50, v = hell(y > 0 ? 0.42 + 0.5 * y : 0.42 + 0.3 * y); c.push(v * 0.985, v, v * 1.015); }
    g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
    s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
    [[0, 34, 6, 34, 20, 7], [-34, 12, 14, 9, 34, 6], [36, 10, 6, 7, 30, 4.5], [10, 8, -38, 34, 10, 2.5], [-6, 16, 40, 30, 9, 4], [0, -13, 40, 60, 18, 1.5]].forEach(function (b) {
      var k = hell(b[5]), m = new T.Mesh(new T.PlaneGeometry(b[3], b[4]), new T.MeshBasicMaterial({ side: T.DoubleSide })); m.material.color.setRGB(k, k, k);
      m.position.set(b[0], b[1], b[2]); m.lookAt(0, 0, 0); s.add(m);
    });
    [[-16, -6, 40, 7, 40], [22, -4, 38, 5, 40]].forEach(function (b) {   // dunkle Fahnen: Kontrast auf Metall
      var m = new T.Mesh(new T.PlaneGeometry(b[3], b[4]), new T.MeshBasicMaterial({ color: 0x1c1f22, side: T.DoubleSide })); m.position.set(b[0], b[1], b[2]); m.lookAt(0, 0, 0); s.add(m);
    });
    var p = new T.PMREMGenerator(r), e = p.fromScene(s, 0.025).texture; p.dispose(); return e;
  }

  /* ---------- Umgebungsverdeckung (SSAO): weiche Dunkelheit in Ecken und Fugen ---------- */
  function verdeckung(r) {
    if (!r.capabilities.isWebGL2 || klein || !CFG.ao) return null;
    var V = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
    var tiefe = new T.WebGLRenderTarget(4, 4, { minFilter: T.NearestFilter, magFilter: T.NearestFilter }); tiefe.depthTexture = new T.DepthTexture(4, 4); tiefe.depthTexture.type = T.UnsignedIntType;
    var ao = new T.WebGLRenderTarget(4, 4, { minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false });
    var U = { tD: { value: tiefe.depthTexture }, P: { value: new T.Matrix4() }, PI: { value: new T.Matrix4() }, px: { value: new T.Vector2() }, rad: { value: 1 } };
    var m1 = new T.ShaderMaterial({ uniforms: U, vertexShader: V, depthTest: false, depthWrite: false, fragmentShader: [
      'varying vec2 vUv;uniform sampler2D tD;uniform mat4 P,PI;uniform vec2 px;uniform float rad;',
      'vec3 vp(vec2 u){float d=texture2D(tD,u).x;vec4 p=PI*vec4(vec3(u,d)*2.-1.,1.);return p.xyz/p.w;}',
      'void main(){float d=texture2D(tD,vUv).x;if(d>=.99999){gl_FragColor=vec4(1.);return;}vec3 p=vp(vUv);',
      'vec3 r=vp(vUv+vec2(px.x,0.))-p,l=p-vp(vUv-vec2(px.x,0.)),t=vp(vUv+vec2(0.,px.y))-p,b=p-vp(vUv-vec2(0.,px.y));',
      'vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b));',
      'float a0=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),s=0.;float rs=rad*P[1][1]*.5/-p.z;',
      'for(int i=0;i<18;i++){float k=(float(i)+.5)/18.,a=a0+float(i)*2.39996;vec2 o=vec2(cos(a),sin(a))*rs*k;o.x*=px.x/px.y;vec3 v=vp(vUv+o)-p;float dd=dot(v,v);',
      's+=max(0.,dot(v,n)-.02*rad)/(dd+.004*rad*rad)*max(0.,1.-dd/(rad*rad))*rad;}',
      'gl_FragColor=vec4(vec3(clamp(1.-s/18.*1.15,.0,1.)),1.);}'].join('\n') });
    var m2 = new T.ShaderMaterial({ uniforms: { t: { value: ao.texture }, px: U.px }, vertexShader: V, depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.SrcColorFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
      fragmentShader: 'varying vec2 vUv;uniform sampler2D t;uniform vec2 px;void main(){float s=0.;for(int x=0;x<4;x++)for(int y=0;y<4;y++)s+=texture2D(t,vUv+(vec2(float(x),float(y))-1.5)*px).r;s=mix(.25,1.,s/16.);gl_FragColor=vec4(s,s,s,1.);}' });
    var q = new T.Mesh(new T.PlaneGeometry(2, 2), m1), sz = new T.Scene(), oc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), tm = new A0({ side: T.DoubleSide }), g = new T.Vector2(), aus = [];
    q.frustumCulled = false; sz.add(q); H.aoMat = m2;
    var raus = function (o) {
      if (!o.visible) return; var m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && (!m.isMeshStandardMaterial || m.clippingPlanes || m.transparent && m.opacity < 0.95 || m.map && m.transparent)) { if (!o.children.length) { o.visible = false; aus.push(o); return; } }
      for (var i = 0; i < o.children.length; i++) raus(o.children[i]);
    };
    return function (male, scene, cam, R) {
      r.getDrawingBufferSize(g); var w = Math.max(2, g.x >> 1), h = Math.max(2, g.y >> 1);
      if (ao.width !== w || ao.height !== h) { tiefe.setSize(w, h); ao.setSize(w, h); U.px.value.set(1 / w, 1 / h); }
      U.P.value.copy(cam.projectionMatrix); U.PI.value.copy(cam.projectionMatrixInverse); U.rad.value = R * 0.11;
      var su = r.shadowMap.autoUpdate, ac = r.autoClear, bg = scene.background, tn = r.toneMapping, oe = r.outputEncoding;
      aus.length = 0; raus(scene); scene.overrideMaterial = tm; scene.background = null; r.shadowMap.autoUpdate = false; r.toneMapping = T.NoToneMapping; r.outputEncoding = T.LinearEncoding;
      r.setRenderTarget(tiefe); r.clear(); male(scene, cam);
      scene.overrideMaterial = null; scene.background = bg; aus.forEach(function (o) { o.visible = true; });
      q.material = m1; r.setRenderTarget(ao); male(sz, oc);
      q.material = m2; r.setRenderTarget(null); r.autoClear = false; male(sz, oc);
      r.autoClear = ac; r.shadowMap.autoUpdate = su; r.toneMapping = tn; r.outputEncoding = oe;
    };
  }

  /* ---------- Renderer ---------- */
  var R0 = T.WebGLRenderer, box = new T.Box3(), b1 = new T.Box3(), mitte = new T.Vector3(), dim = new T.Vector3();
  T.WebGLRenderer = function (o) {
    var r = new R0(Object.assign({}, o, { antialias: true, powerPreference: 'high-performance' })), env = null, aoP = 0, radius = 1, n = 0, intern = false, boden = null, sig = '', zeit = [], letzte = 0, stufe = 0;
    r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = CFG.belichtung;
    r.shadowMap.enabled = !!CFG.schatten; r.shadowMap.type = T.PCFSoftShadowMap;
    var spr = r.setPixelRatio.bind(r), groesse = r.setSize.bind(r), pr = 1;
    r.setPixelRatio = function (v) { pr = klein ? Math.min(v, 1.75) : v; spr(pr); };
    var male = r.render.bind(r);
    function einrichten(scene) {
      box.makeEmpty(); var zahl = 0;
      (function lauf(q) {
        if (!q.visible) return;
        if (q.isMesh && q !== boden && !q.isInstancedMesh && q.geometry && q.geometry.attributes.position) {
          var m = Array.isArray(q.material) ? q.material[0] : q.material;
          if (m.isMeshStandardMaterial) {
            var fest = !m.transparent || m.opacity > 0.9 && !m.map;
            q.castShadow = fest; q.receiveShadow = true; zahl++;
            if (!q.geometry.boundingBox) q.geometry.computeBoundingBox();
            b1.copy(q.geometry.boundingBox).applyMatrix4(q.matrixWorld); if (isFinite(b1.min.x + b1.max.x)) box.union(b1);
          }
        }
        for (var i = 0; i < q.children.length; i++) lauf(q.children[i]);
      })(scene);
      if (box.isEmpty()) return;
      box.getCenter(mitte); box.getSize(dim); var R = dim.length() / 2; uF.value = 1 / R; radius = R;
      var L = lichter[0];
      if (L && L.castShadow) {
        if (!L.hfsR) L.hfsR = L.position.clone().normalize();
        L.position.copy(mitte).addScaledVector(L.hfsR, 2.5 * R); L.target.position.copy(mitte); L.target.updateMatrixWorld();
        var c = L.shadow.camera; c.left = c.bottom = -R * 1.05; c.right = c.top = R * 1.05; c.near = R * 0.5; c.far = R * 5; c.updateProjectionMatrix();
        L.shadow.bias = -0.0006; L.shadow.normalBias = R * 0.0035;
      }
      if (CFG.boden && CFG.schatten) {
        if (!boden) {
          boden = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.3 })); boden.rotation.x = -Math.PI / 2; boden.receiveShadow = true; boden.raycast = function () {}; boden.renderOrder = -1; scene.add(boden);
        }
        var s = zahl + ''; if (s !== sig || box.min.y < boden.position.y) { sig = s; boden.position.set(mitte.x, box.min.y - R * 0.004, mitte.z); boden.scale.set(R * 8, R * 8, 1); boden.updateMatrixWorld(); }
      }
    }
    r.render = function (scene, cam) {
      if (intern) return male(scene, cam);
      if (!env) { intern = true; try { env = studio(r); } catch (e) { env = null; } intern = false; }
      if (!scene.environment && env) { scene.environment = env; }
      if (n < 4 || n % 45 === 0) { scene.updateMatrixWorld(); einrichten(scene); }
      n++; male(scene, cam);
      if (aoP === 0) aoP = verdeckung(r);
      if (aoP && !stufe) aoP(male, scene, cam, radius);
      // langsames Gerät: erst Auflösung, dann Schatten zurücknehmen
      var t = performance.now(), d = t - letzte; letzte = t; if (d < 400 && n > 20) zeit.push(d);
      if (zeit.length >= 50) {
        var mw = zeit.reduce(function (a, b) { return a + b; }, 0) / zeit.length; zeit = [];
        if (mw > 42 && stufe < 2) { stufe++; if (stufe === 1) { spr(Math.min(1, pr)); } else { r.shadowMap.autoUpdate = false; spr(0.75); } H.stufe = stufe; }
      }
    };
    H.renderer = r; return r;
  };
})();
