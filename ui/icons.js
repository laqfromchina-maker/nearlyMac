// The same application can appear in the Dock, Launchpad and search at once.
// Give every inline SVG its own paint servers and clipping paths.
globalThis.appIcon = (() => {
  let serial = 0;
  const tile =
    'M50 3H35C24 3 17 4 11 10S3 23 3 35V65C3 77 5 84 11 90S24 97 35 97H65C76 97 83 96 89 90S97 77 97 65V35C97 23 95 16 89 10S76 3 65 3Z';
  const path = (d, fill, attrs = '') => `<path d="${d}" fill="${fill}" ${attrs}/>`;
  const circle = (x, y, r, fill, attrs = '') =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${attrs}/>`;
  const rect = (x, y, w, h, r, fill, attrs = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${attrs}/>`;
  const stroke = (color, width) =>
    `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
  const line = (d, color, width, attrs = '') => path(d, 'none', `${stroke(color, width)} ${attrs}`);
  const group = (transform, children) => `<g transform="${transform}">${children}</g>`;
  const repeat = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('');
  const label = (x, y, content, size, weight, color) =>
    `<text x="${x}" y="${y}" text-anchor="middle" fill="${color}" font-family="Segoe UI,Microsoft YaHei UI,sans-serif" font-size="${size}" font-weight="${weight}" style="letter-spacing:normal">${content}</text>`;
  const ring = (radius, color, width, count = 0, fraction = 0.5) => {
    const step = count ? (2 * Math.PI * radius) / count : 0;
    const dash = count
      ? `stroke-dasharray="${step * fraction} ${step * (1 - fraction)}" stroke-dashoffset="${(step * fraction) / 2}"`
      : '';
    return circle(50, 50, radius, 'none', `stroke="${color}" stroke-width="${width}" ${dash}`);
  };
  const sheet = 'M22 3H61L83 25V91Q83 97 77 97H22Q16 97 16 91V9Q16 3 22 3Z';

  return function appIcon(id) {
    const prefix = 'app-icon-' + ++serial + '-';
    const defs = [];
    function define(tag, attributes, contents) {
      const key = prefix + defs.length;
      defs.push(`<${tag} id="${key}" ${attributes}>${contents}</${tag}>`);
      return `url(#${key})`;
    }
    function stops(colors) {
      const list = colors.split(' ');
      return list
        .map((color, i) => `<stop offset="${i / (list.length - 1)}" stop-color="#${color}"/>`)
        .join('');
    }
    const vertical = (colors) => define('linearGradient', 'x2="0" y2="1"', stops(colors));
    const across = (colors) => define('linearGradient', 'x2="1" y2="0"', stops(colors));
    const radial = (colors, cx = 0.5, cy = 0.5, r = 0.5) =>
      define('radialGradient', `cx="${cx}" cy="${cy}" r="${r}"`, stops(colors));
    function clip(shape, children) {
      return `<g clip-path="${define('clipPath', '', shape)}">${children}</g>`;
    }
    const base = (colors, art) =>
      path(tile, vertical(colors)) +
      clip(path(tile, '#fff'), art) +
      path(tile, 'none', stroke('#0001', 0.65)) +
      group('translate(.5 1) scale(.99 .986)', path(tile, 'none', stroke('#ffffff40', 1)));
    const paper = () => vertical('ffffff ffffff f2f3f6');
    const steel = () => vertical('ffffff d2d5da a1a5ac');
    const emboss = (d) => group('translate(0 1.8)', path(d, '#0002')) + path(d, paper());
    function folder(download) {
      const tab = 'M2 23Q2 16 9 16H34Q38 16 41 19L46 24H90Q98 24 98 32V80Q98 87 90 87H10Q2 87 2 80Z';
      const front = 'M2 41Q2 35 8 35H44Q48 35 52 32L57 28H92Q98 28 98 34V81Q98 87 92 87H8Q2 87 2 81Z';
      return (
        path(tab, vertical('48bef5 107ece 1f9be2'), stroke('#117ab84a', 0.8)) +
        rect(6, 31, 88, 42, 4, '#eafaff') +
        path(front, vertical('a8e7ff 69c7fd 40acef'), stroke('#0086cc44', 0.7)) +
        line('M3 42Q3 36 9 36H44Q49 36 53 33L58 29H91Q97 29 97 34', '#fff8', 1.25) +
        (download
          ? circle(50, 59, 21, '#0479c84a') + line('M50 46V69M39 59L50 70L61 59', '#c4f1ff', 5)
          : '')
      );
    }
    function documentIcon(editable) {
      return (
        path(sheet, vertical('ffffff fcfdfd e3e6ee'), stroke('#9399a8', 0.75)) +
        path('M60 4V22Q60 28 66 28H83L82 25Z', '#32415722') +
        path('M61 3V20Q61 25 66 25H83Z', vertical('e0e5ed bac0cb')) +
        line('M27 21H47', '#697c97', 3.8) +
        repeat(7, (i) => line(`M27 ${36 + i * 7.3}h${i === 6 ? 26 : 45}`, '#b0b9c9', 2.4)) +
        (editable
          ? group(
              'rotate(36 65 56)',
              rect(60, 7, 12, 72, 1, '#0002') +
                rect(59, 5, 12, 73, 1, across('08386e 167bf2 54bcfa 1264c2 002f6e')) +
                rect(59, 3, 12, 9, 2, steel()) +
                path('M59 78H71L65 96Z', across('c69564 ffe1b4 c28a55')) +
                path('M62 88H68L65 96Z', '#27252c'),
            )
          : '')
      );
    }
    function artwork() {
      switch (id) {
        case 'finder': {
          const face = 'M59 0Q41 23 38 54Q38 56 40 56H55Q54 79 63 100H100V0Z';
          return base(
            '26c3ff 1494ff 0071ed',
            group('translate(-1 0)', path(face, '#0052af40')) +
              path(face, vertical('ffffff f6faff d2e6ff')) +
              line('M27 27V38M73 27V38M17.5 62Q50 84 82.5 62', '#101e3b', 3.8),
          );
        }
        case 'launchpad': {
          const colors = [
            'ff7863 f02b3b',
            'ffac35 f85e0b',
            'd481ff 9e40e3',
            '66e866 1cbb45',
            '62ceff 178cf7',
            'ffd06c f18428',
            'c399ff 9257de',
            'ffed67 ffc30a',
            '65afff 1e63e5',
          ];
          return base(
            'f4f4f7 dbdcdf b6b9bf',
            colors
              .map((color, i) => {
                const x = 14 + (i % 3) * 25,
                  y = 14 + Math.floor(i / 3) * 25;
                return (
                  rect(x, y + 1.4, 22, 22, 6, '#36395230') +
                  rect(x, y, 22, 22, 6, vertical(color), stroke('#0001', 0.8)) +
                  line(`M${x + 3} ${y + 2}q1 -1 4 -1h8q3 0 4 1`, '#ffffff60', 0.9)
                );
              })
              .join(''),
          );
        }
        case 'safari':
          return base(
            'ffffff f8f9fc e3e4ea',
            circle(50, 51.2, 42.3, '#07226035') +
              circle(50, 50, 42, vertical('1ee4ff 09adff 0568f7 1550e4')) +
              ring(41.8, '#076ae450', 0.9) +
              ring(37.75, '#fff', 3.5, 60, 0.24) +
              ring(36.2, '#fff', 6.6, 30, 0.13) +
              group(
                'rotate(45 50 50)',
                path('M52 5L59 52L52 98L45 52Z', '#05207949') +
                  path('M43 50L50 3L57 50Z', '#ff5960') +
                  path('M50 3L57 50H50Z', '#f01425') +
                  path('M43 50H57L50 97Z', '#fff') +
                  path('M50 50H57L50 97Z', '#d2deed'),
              ),
          );
        case 'messages':
          return base(
            '61fe79 24df4d 00b82e',
            emboss(
              'M50 17C29 17 13 30 13 47Q13 63 29 72Q28 78 21 84Q32 83 40 77Q45 78 50 78C71 78 87 65 87 47S71 17 50 17Z',
            ),
          );
        case 'mail':
          return base(
            '1979f7 129bff 42dcfd',
            rect(12, 25, 76, 54, 7, '#21579933') +
              rect(12, 23, 76, 54, 7, paper()) +
              line('M11 73L39 49M89 73L61 49', '#23adff', 2.2) +
              path('M12 27L45 54Q50 58 55 54L88 27', '#fff', stroke('#22a6fe', 2.6)),
          );
        case 'maps':
          return base(
            'f4e3b4 f7ecce',
            path('M0 0H63L35 55L0 67Z', '#89dc65') +
              path('M100 0H79L50 59L100 40Z', '#c4e7fd') +
              path('M100 54L0 84V100H100Z', '#b3dd96') +
              line('M14 0L42 106M34 0L61 99M91 13L100 38M79 58L93 96M0 36L55 17', '#fff', 3.7) +
              line('M-3 78L103 42M69 -4L13 104', '#fff', 18) +
              line('M-3 78L103 42', '#ffbf40', 12) +
              line('M69 -4L13 104', '#337fff', 11.5) +
              circle(46, 49, 23.8, '#183e7430') +
              circle(46, 47, 23.4, '#fff') +
              circle(46, 47, 20.7, vertical('42b2ff 0774ff 0059dc')) +
              path('M46 30L58 59L46 54L34 59Z', '#fff', stroke('#fff', 1.5)),
          );
        case 'photos': {
          const petals = [
            'ff9710 ffc842',
            'ffc900 ffe549',
            '7bcd1f b6e031',
            '14c8ad 46d7bb',
            '2185fa 4cb5fc',
            '6d54df 9271ef',
            'e43195 f47db5',
            'ff4630 ff7972',
          ];
          return base(
            'ffffff ffffff f2f2f4',
            '<g style="isolation:isolate">' +
              petals
                .map((colors, i) =>
                  group(
                    `rotate(${i * 45} 50 50)`,
                    rect(
                      38,
                      8,
                      24,
                      39.5,
                      12,
                      vertical(colors),
                      'opacity=".91" style="mix-blend-mode:multiply"',
                    ),
                  ),
                )
                .join('') +
              '</g>',
          );
        }
        case 'calendar': {
          const today = new Date();
          return base(
            'ffffff ffffff f1f1f3',
            label(50, 27, '周' + '日一二三四五六'[today.getDay()], 18, 600, '#eb3a34') +
              label(50, 82, today.getDate(), 65, 300, '#18181a'),
          );
        }
        case 'notes':
          return base(
            'ffffff fffef9 eeeeea',
            rect(0, 0, 100, 31, 0, vertical('ffde34 ffb900')) +
              line('M0 31H100', '#ce8c21', 0.8) +
              line('M0 35H100', '#a8a39b', 1, 'stroke-dasharray="1 3"') +
              line('M0 50H100M0 66H100M0 82H100', '#c3c0bd', 1),
          );
        case 'music':
          return base(
            'ff637d fa324f e80e38',
            emboss(
              'M40 30Q40 26 44 25L71 19Q76 18 76 23V65C76 73 70 77 62 77Q54 77 54 70C54 61 62 61 69 59Q71 58 71 56V36L45 42V72C45 80 38 84 30 84Q22 84 22 77C22 68 31 68 38 66Q40 65 40 63Z',
            ),
          );
        case 'settings': {
          const silver = steel();
          const curvedSteel = radial('676a71 ffffff 868a93 f7f7fa a3a6af');
          return base(
            'e9e9eb d0d0d5 92959d',
            circle(50, 51, 42.5, '#ffffff90') +
              circle(50, 50, 42, vertical('1d1e23 494951 202025')) +
              repeat(6, (i) => ring(29 + i * 2.2, '#090a0d', 1)) +
              ring(36, '#aeb0bb', 8, 60, 0.34) +
              ring(32.5, '#191a21', 3) +
              ring(31, silver, 7, 40, 0.65) +
              circle(50, 50, 29.5, silver) +
              circle(50, 50, 26.5, '#171821') +
              ring(24.4, '#62616a', 2.5) +
              ring(24.5, '#101016', 3.8, 36) +
              ring(19, curvedSteel, 3.5) +
              repeat(3, (i) =>
                group(
                  `rotate(${i * 120} 50 50)`,
                  path('M46 47L44 24H56L54 47Z', silver, stroke('#343540', 0.7)),
                ),
              ) +
              circle(50, 50, 13, silver) +
              circle(50, 50, 10.7, '#14151d') +
              ring(9.2, '#9e9fa8', 1.2) +
              circle(50, 50, 7.5, vertical('252633 515157')),
          );
        }
        case 'terminal':
          return base(
            'dedee2 86868d b9bac2',
            group(
              'translate(3.2 3.2) scale(.936)',
              path(tile, vertical('39393b 171719 050507'), stroke('#131316', 1)),
            ) + line('M23 27L39 41L23 55M44 56H66', '#fafafa', 4.5),
          );
        case 'store':
          return base(
            '17cbff 0793fa 0462eb',
            line('M43 21L76 78M57 21L24 78M17 62H83', '#0064e260', 9.5) +
              line('M43 19L50 31M57 19L33 60M17 60H51M67 60H83', '#fff', 9.5) +
              path('M48 55.25Q57 54 59 64.75H47Z', '#fff') +
              path('M57 33Q50 38 54 46L72 78L80 73L57 33Z', '#fff') +
              circle(76, 75.5, 4.75, '#fff') +
              path('M24 68Q30 66 33 72L28 79A4.75 4.75 0 0 1 20 74Z', '#fff'),
          );
        case 'trash': {
          const bin = 'M12 17Q50 33 88 17L78 88C76 100 24 100 22 88Z';
          return (
            `<ellipse cx="50" cy="17" rx="38" ry="10.5" fill="${vertical('858d9a e3e6eb')}" stroke="#c3c9ce" stroke-width="2"/>` +
            group(
              'rotate(-19 37 39)',
              rect(21, 9, 33, 59, 2, '#efefed') + line('M26 16H49M26 20H48M26 24H46', '#9197a3', 1.5),
            ) +
            group(
              'rotate(13 64 43)',
              rect(54, 6, 21, 58, 2, '#e4b772') + rect(55, 11, 23, 46, 2, '#a2c2e5'),
            ) +
            path(
              bin,
              across('939ca8e6 ffffffe6 d7dadfdb c1cad6cf fbfdfef0 aab2bcd9'),
              stroke('#86909c99', 1),
            ) +
            clip(
              path(bin, '#fff'),
              repeat(8, (i) =>
                line(
                  `M14 ${33 + i * 7.4}Q50 ${47 + i * 7.4} 86 ${33 + i * 7.4}`,
                  '#646c7d80',
                  2.3,
                  'stroke-dasharray="0.5 4.5"',
                ),
              ),
            ) +
            line('M12 17C18 31 82 31 88 17', '#fafcfe', 3)
          );
        }
        case 'folder':
          return folder(false);
        case 'download':
          return folder(true);
        case 'drive': {
          const top = 'M19 11Q20 7 25 7H75Q80 7 81 11L93 68Q93 73 88 73H12Q7 73 7 68Z';
          const body = 'M7 68H93V86Q93 92 87 92H13Q7 92 7 86Z';
          const metal = across('636971 d3d7de 989da4 aeb4bc c3c9ce a3a9b0 757b83');
          const bevel = across('90959a f9fcff b8bcc2 dadfe3 ffffff 868b91');
          const screw = radial('777b84 b2b6be 686b72 ebeced');
          return (
            path(body, metal, stroke('#4e535b', 0.85)) +
            path(top, bevel, stroke('#7b8189', 0.85)) +
            path(
              'M20 12Q21 8 25 8H75Q79 8 80 12L91 67Q91 71 87 71H13Q9 71 9 67Z',
              vertical('c1c6ce f5f6f7 dee1e5 b8bdc3'),
            ) +
            path(
              'M23 15Q24 12 27 12H73Q76 12 77 15L86 62Q87 67 83 67H17Q13 67 14 62Z',
              vertical('b9bdc2 eaebec d0d4da'),
              stroke('#a2a7ad', 0.75),
            ) +
            line('M9 73Q12 74 14 74H86Q88 74 91 73', '#fbfdff', 1.25) +
            line('M8 76H92', '#535860', 1.6) +
            [
              [27, 16],
              [73, 16],
              [19, 62],
              [81, 62],
            ]
              .map(
                ([x, y]) =>
                  circle(x, y, 2.1, screw) + line(`M${x - 0.7} ${y + 0.55}l1.4 -1.1`, '#4a4b50', 0.85),
              )
              .join('') +
            rect(69, 82, 15, 3.6, 1.8, '#454a50') +
            rect(70, 83, 13, 1.6, 0.8, '#ecffff') +
            line('M17 83H34', '#6b7179', 1.2) +
            line('M17 85H34', '#e3e5e9', 0.8)
          );
        }
        case 'computer':
          return (
            path('M39 66H61L64 88L72 92H28L36 88Z', vertical('727884 8b8e96 f1f1f5 b2b7c0')) +
            rect(27, 91, 46, 2.5, 1.2, '#999fa8') +
            rect(1, 10, 98, 68, 6, steel()) +
            path('M1 67V16Q1 10 7 10H93Q99 10 99 16V67Z', '#21242a') +
            rect(5, 14, 90, 49, 0, vertical('46c5f9 2960da 281e79')) +
            path('M5 51Q24 47 40 28Q51 15 73 14H95V63H5Z', vertical('f66f86 ffbc8e')) +
            path('M5 47Q29 23 58 36T95 37V63H5Z', vertical('fc3759 841488')) +
            path('M5 56Q24 44 51 51T95 47V63H5Z', vertical('3187ee 172096')) +
            circle(50, 72.5, 2.8, '#464a55')
          );
        case 'explorer':
          return (
            path(
              'M3 21Q3 14 10 14H35L46 24H90Q97 24 97 31V80Q97 86 91 86H9Q3 86 3 80Z',
              vertical('ffb31e f78800'),
            ) +
            rect(8, 30, 84, 36, 4, '#e8eef5') +
            rect(3, 36, 94, 51, 6, vertical('ffe581 ffbb35 f49a03')) +
            path('M17 60H83V82Q83 93 71 93H29Q17 93 17 82Z', vertical('69cfff 178deb 0462cb')) +
            rect(31, 65, 38, 8, 4, '#0f3c74') +
            rect(34, 65, 32, 4, 2, '#d7e2ea')
          );
        case 'calculator':
          return base(
            '58595e 292b30 191a1c',
            label(70, 29, '0', 25, 400, '#fff') +
              repeat(16, (i) =>
                circle(
                  20 + (i % 4) * 20,
                  40 + Math.floor(i / 4) * 15,
                  6.4,
                  i % 4 === 3 ? '#ff9f0b' : i < 4 ? '#bcbcc2' : '#76777c',
                ),
              ) +
              line('M77 40H83M80 37V43M77 55H83M77 69H83M77 72H83M77 84H83M77 87H83', '#fff', 1.7),
          );
        case 'clock': {
          const time = new Date();
          const minutes = time.getMinutes();
          return base(
            '3a393e 151516',
            circle(50, 50, 42.4, paper()) +
              ring(39.2, '#777780', 2.5, 60, 0.25) +
              ring(38.1, '#151517', 4.6, 12, 0.09) +
              repeat(12, (i) =>
                label(
                  50 + 29 * Math.sin((i * Math.PI) / 6),
                  54 - 29 * Math.cos((i * Math.PI) / 6),
                  i || 12,
                  11,
                  600,
                  '#17171d',
                ),
              ) +
              group(
                `rotate(${30 * time.getHours() + minutes / 2} 50 50)`,
                line('M50 50V31', '#141418', 4.6),
              ) +
              group(`rotate(${6 * minutes} 50 50)`, line('M50 50V19', '#141418', 3.3)) +
              circle(50, 50, 3.7, '#111') +
              group(`rotate(${6 * time.getSeconds()} 50 50)`, line('M50 58V15', '#fc7b0a', 1.55)) +
              circle(50, 50, 2, '#fc7b0a'),
          );
        }
        case 'camera':
          return base(
            'efeff1 b9bbc1 8f9097',
            path('M0 33H100V79H0Z', vertical('34363e 222327 121314')) +
              rect(72, 15, 13, 9, 2, '#fffdea', stroke('#737580', 1)) +
              circle(18, 21, 3.5, '#ce2830') +
              circle(50, 54, 34, '#101114') +
              circle(50, 54, 32, steel()) +
              circle(50, 54, 28, '#101116') +
              circle(50, 54, 24, radial('181324 45356f 094253 090f20 303e51')) +
              circle(50, 54, 13, radial('111127 040716 2a2754')) +
              circle(42, 41, 5, '#cee3ffb0') +
              circle(58, 60, 3, '#9df2fb8c'),
          );
        case 'edge':
          return (
            path(
              'M3 53C3 25 21 3 50 3C78 3 97 26 97 49Q84 39 68 46C52 24 19 29 3 53Z',
              across('0373d5 13b7db 4ce679'),
            ) +
            path(
              'M3 53C6 29 56 16 68 46C53 34 31 43 32 65Q34 86 62 95C32 103 3 80 3 53Z',
              vertical('1270c2 079bef 0f57b9'),
            ) +
            path(
              'M34 47C24 77 70 86 90 72C75 104 25 103 21 67Q20 51 34 47Z',
              vertical('06418f 06499e 0473ca'),
            ) +
            path(
              'M50 3C80 3 97 24 97 48Q97 69 72 69Q51 68 46 56C60 62 73 53 67 41Q64 31 48 28Z',
              radial('75ed92 21cdac 0bafa9', 0.8, 0.12, 1.1),
            )
          );
        case 'paint':
          return (
            path(
              'M50 7C-4 7 -14 86 38 94Q53 96 51 80Q49 67 63 65Q94 64 94 44Q91 9 50 7Z',
              vertical('ffe9b7 e6a766 b27640'),
              stroke('#986136', 1),
            ) +
            circle(37, 68, 8, '#8a4d29') +
            ['#ee3933', '#ff9c02', '#ffe730', '#3acc55', '#0085fe', '#682cd3']
              .map((c, i) =>
                circle(
                  [72, 51, 31, 18, 16, 24][i],
                  [32, 21, 26, 41, 59, 77][i],
                  7.5,
                  c,
                  stroke('#0002', 0.8),
                ),
              )
              .join('') +
            group(
              'rotate(39 70 54)',
              path('M69 1Q80 2 76 65H64Q64 4 69 1Z', across('95342c f17850 94221b')) +
                rect(64, 59, 12, 14, 2, across('6f7880 ffffff 879199')) +
                path('M64 72Q53 81 62 98Q65 94 73 91Q84 85 76 72Z', vertical('20262f 3c302f 1687ec')),
            )
          );
        case 'text':
          return documentIcon(true);
        case 'file':
        default:
          return documentIcon(false);
      }
    }
    const art = artwork();
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true" focusable="false" style="display:block;pointer-events:none"><defs>${defs.join('')}</defs>${art}</svg>`;
  };
})();
