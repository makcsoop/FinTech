/* ============================================================
   Honey Money · «О нас» — процедурный 3D-глобус на чистом WebGL
   Без библиотек и внешних текстур: точки суши строятся из грубых
   контуров материков (lon/lat), дуги — по большим кругам в три этапа:
   Москва → Китай (хаб) → пилоты (Эр-Рияд, Тегеран) → переговоры (Исламабад, Доха, Джакарта).
   API: window.HMGlobe.create(canvas, opts) → { focus, setStage, setActive, reveal, destroy }
   opts.manual — дуги не появляются сами, их открывает reveal(n).
   Если WebGL недоступен — рисуется статичная SVG-карта из тех же данных.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- грубые контуры суши [lon, lat, lon, lat, …] ---------- */
  var LAND = [
    // Северная Америка
    [-166,68.5,-163,70.3,-156,71.4,-141,69.7,-129,70,-116,68.9,-108,68,-97,68,-94,71.5,-90,69,-94,61,-93,58.5,-88,56.5,-82,55,-79.5,51.5,-78.5,55,-77,60.5,-78,62.5,-72,61,-65,60,-61.5,56,-56,52,-60,50,-66,49.5,-64.5,48.5,-61,46,-66,44.5,-70,43.5,-70.5,41.8,-74,40.5,-76,38,-75.7,35.3,-78,33.8,-81,31.5,-80.2,27,-80.5,25.2,-81.7,26.5,-82.7,28,-83.5,30,-86,30.4,-89.5,30.2,-90,29,-94,29.6,-97.2,27.5,-97.5,24,-97.7,21.5,-96,19,-94.5,18.2,-91,18.8,-90.3,21,-87,21.5,-87.6,18.5,-88.3,16,-84,15.9,-83.4,14,-83.7,11,-82,9,-79.5,9.5,-77.3,8,-78.3,7.5,-80,7.3,-83,8.3,-85.7,10,-87.5,13,-91.5,14,-94,16,-96.5,15.7,-100,17,-105.5,20,-105.7,22.5,-108,25,-110.5,27.5,-112.5,29.5,-114.7,31.8,-114.5,30,-112.5,27,-110.3,24,-109.5,23,-112,24.8,-114,28,-115.7,30,-117.1,32.5,-118.5,34,-120.6,34.6,-122.5,37.5,-124,40.5,-124.5,43,-124,46.5,-124.7,48.4,-123,49,-127.5,50.5,-130,54,-133,57,-137,58.5,-140,59.8,-146,60.5,-151,59.5,-154,57.5,-158,56.5,-162,55,-164.5,54.5,-160,58.5,-162,60,-165.5,61.5,-164.7,63.3,-161,64.5,-166,65.3],
    // Канадский Арктический архипелаг и Баффинова Земля
    [-125,72,-118,77,-100,79,-85,80.5,-70,83,-60,82.5,-75,79,-80,76.5,-90,74.5,-100,73,-110,72.5],
    [-90,72,-80,73.5,-73,71.5,-66,68,-62,66.5,-65,63,-71,62.5,-78,64.5,-84,66.5,-90,69],
    // Гренландия, Исландия
    [-73,78,-66,81,-50,82.5,-30,83.5,-20,82,-18,77,-20,73,-22,70.3,-27,68.3,-33,67,-40,65,-43,60,-48,61,-51,64,-53.5,67,-54,70.5,-56,73.5,-61,76,-68,77],
    [-24,65.5,-22,66.4,-16,66.5,-13.5,65.2,-15,64.3,-18.5,63.4,-22.5,63.8],
    // Куба, Гаити
    [-85,21.9,-82,23.2,-80,23.1,-77,21.6,-74.2,20.2,-77.7,19.9,-78.5,21.5,-81.5,22.2],
    [-74.4,18.5,-72.8,19.9,-70,19.7,-68.4,18.6,-70,18.2,-71.5,17.6],
    // Южная Америка
    [-77.3,8,-75.5,10.5,-72,12,-68,10.5,-64,10.6,-61,10.2,-59,8,-57,6,-53,5.5,-51,4,-50,1.8,-49.5,0,-48,-1,-44.5,-2.5,-41,-3,-38.5,-3.7,-35.2,-5.5,-34.8,-7.5,-35.5,-9.5,-37.5,-12,-39,-14,-39,-17.5,-40,-20,-41,-22,-43,-23,-45,-23.7,-48.5,-26,-48.7,-28.5,-51,-31,-53,-33.7,-54.9,-34.9,-57.5,-35,-57.5,-38,-62,-38.8,-62.3,-40.6,-65,-41,-64.5,-42.5,-65.5,-45,-67.5,-46.5,-66,-48,-68.5,-50.5,-69,-52,-68.6,-54.9,-71,-55,-74,-52,-75.5,-48,-74,-44,-73.6,-40,-73.5,-37,-71.6,-33,-71.5,-28,-70.4,-23,-70.3,-18.3,-72,-17,-76,-14,-77.5,-11.5,-79.5,-7.5,-81.2,-5.5,-80.3,-3.4,-80.9,-1,-80,1,-78.5,2.5,-77.3,4,-77.4,6.5],
    // Африка
    [-17,21,-16,24,-14.5,26,-13,27.8,-9.8,30,-9.5,32.5,-6.8,34,-5.9,35.8,-2,35.1,1,36.5,5,36.8,10,37.2,11,36.5,10.2,34.5,11,33.2,15,32.3,19.8,30.6,20,32,23,32.7,25,31.7,29,30.9,32.3,31.3,34.2,31.3,34.9,29.5,34.2,27.8,32.8,29.5,33.8,27,35.5,24,37.2,21,38.5,18,39.5,15.5,41.5,13.5,43.3,11.5,45,10.5,49,11.3,51.2,11.8,51,10,49,6,46,2,43,-1,40.5,-2.5,39.2,-5,39.3,-8,40.4,-10.5,40.6,-14.5,39,-17,36,-19,35.3,-22,35.5,-24,32.8,-26,32.4,-28.6,30,-31.3,27.5,-33.5,25,-34,20,-34.8,18.4,-34,18,-32,16.5,-28.6,15,-26.5,14.4,-22.5,11.8,-17.3,12.3,-13,13.8,-10.7,13,-8.5,12.2,-6,12,-4.8,9,-1.5,9.4,1,9.8,3.5,8.5,4.6,6.5,4.3,4.5,6.3,2,6.3,-1,5.2,-4,5.2,-7.5,4.4,-9.5,5.6,-11.5,7,-13.3,8.5,-15,10.9,-16.7,12.5,-17.2,14.7,-16.5,16.2,-16.1,18.5,-16.5,19.6],
    // Мадагаскар
    [49.3,-12,50.5,-15.5,49.5,-17.5,48,-22,47,-25,45,-25.5,43.6,-23.5,43.3,-21.5,44.4,-19,44,-17,46,-15.8,48,-14],
    // Евразия
    [-5.6,36,-6.4,36.8,-7.5,37.2,-8.9,37,-8.7,40,-8.9,42,-9.3,43,-7.7,43.8,-3.8,43.4,-1.6,43.4,-1.2,46,-2.2,47.3,-4.7,48,-1.6,48.7,0.2,49.6,1.6,50.9,3.2,51.3,4.6,52.8,5.8,53.5,8.6,53.8,8.6,55.5,8.2,56.8,10.6,57.7,10.5,56.2,10.9,54.3,13,54.4,14.5,54,18.5,54.6,21,55.2,21.1,57,23.5,57.2,24.3,59.3,28,59.6,29.5,60.1,26,60.4,22.5,60.3,21.5,61.5,21.3,63.2,25,65,24,65.8,22,65.6,21,64.5,19,63.4,17.3,62.4,17.4,60.6,18.7,59.9,16.5,58.4,16.7,56.5,14.3,55.5,12.8,55.5,11.8,57.6,11.1,59,10.4,59.4,8,58,5.6,58.8,5,60.5,5.3,62.2,8,63.5,10.5,64.5,12.5,66,14.5,68,16.5,69,19,70,23,70.6,26,71,28.5,70.9,31,70.3,33,69.3,36,69,41,67.5,44,68.4,53,68.5,59,69,66,69.5,68,72.5,71,72.8,73,70,75,72.5,80,73.5,87,74.5,95,76,104,77.7,113,73.7,120,73,127,73.5,131,71,140,72.4,150,71.5,160,69.6,170,70,178,69.5,180,68.8,185,67,190,66,188,64.5,182,65,179,62.5,173,61,170,60,165,60.2,163,59.8,163.5,58,162,56.5,160,54.5,158.5,52.5,156.7,51,156.3,53.5,156,57,160,61,155,59.3,150,59.6,143,59.3,141,57,137.5,54,140.5,53.2,141.3,51.5,140.5,48.5,138,46,135,43.5,132,43,130.7,42.3,129.7,41,128,39,129.4,37,129.3,35.3,127,34.6,126.3,34.7,126.5,37,124.8,38,124.3,39.9,121.5,39,121,40.8,119,39.3,117.7,39,118.9,37.5,120.7,37.8,122.5,37,120.3,36,119.2,35,120.8,32.5,121.9,31,121.5,29,119.6,26,117.5,23.7,114.2,22.3,111,21.5,110,20.2,108.5,21.6,106.7,20.4,105.8,18.6,108,15.5,109.3,12,107,10.4,105,8.7,104.8,10.3,103,11,100.8,13.5,99.3,10.5,100.3,7,101.5,6.8,103.4,4.5,104.2,1.4,103.4,1.3,101,2.6,100.3,5,98.5,8,98.3,10,97.6,16.5,94.5,16,94.2,18.5,92.3,20.8,91.8,22.4,90,22,88,21.6,86.8,20.3,85,19.3,82.3,16.6,80.2,15.4,80.2,13,79.8,10.3,77.5,8.1,76.3,9.5,74.8,12.8,73.5,15.8,72.8,19,72.7,21,70.5,20.8,68.8,22.3,67.3,24.5,66.6,25.4,61.6,25.2,57.3,25.7,56.4,27,54,26.7,51.5,27.9,50.2,30,48.5,30,47.9,29.5,48.3,28,50.2,26.2,50.8,24.7,51.6,24.3,51.5,26,52,23.9,54,24.1,56,26.1,56.4,24.5,58.6,23.6,59.8,22.3,58.5,20.5,57.7,19,55.4,17.7,52.5,16.5,49,14.5,45,12.8,43.4,12.7,42.7,15.7,42.6,17,40.8,19.6,39,22,38.4,24.2,37,26,35.1,28.2,34.9,29.5,35,32.8,35.9,35,36.2,36.6,34.5,36.8,32,36.3,30.5,36.4,28,36.7,26.5,38.4,26.2,40,29,41,31.5,41.2,35,42,38,41,41.5,41.5,41.7,42.5,39.9,43.4,38,44.5,36.6,45.2,33.5,44.5,32.6,45.4,31,46.6,30.2,45.8,28.6,44,27.9,42.9,28.1,41.6,26,40.8,23.9,40.7,22.9,40.5,23.5,38,22.4,36.5,21.7,36.9,21.1,38.3,19.5,40.4,19.4,42,16,43.5,13.7,45.3,12.3,45.3,12.4,44.3,14,42.6,16,41.4,18.5,40.2,17,39.1,16.6,38,16.2,39.7,15.1,40.2,13,41.3,11,42.4,10.3,43.8,8.8,44.4,7.6,43.8,6,43.1,4,43.5,3.1,43.1,3.2,41.9,1,41,0,39.4,-0.4,38.3,-0.8,37.6,-2.1,36.7,-4.5,36.7],
    // Британия, Ирландия
    [-5.7,50,-3,50.6,0,50.8,1.4,51.2,1.7,52.6,0.2,53.4,-0.2,54.1,-1.6,55.6,-2.1,57.2,-1.8,57.6,-3.5,58.6,-5,58.6,-6.2,57.5,-5.6,56.3,-4.9,55.5,-5.1,54.8,-3.5,54.6,-3.1,53.9,-4.5,53.3,-4.3,52.5,-5.2,51.8,-3.5,51.5,-4.2,51.2],
    [-6,52,-6.2,54,-5.5,54.6,-7.3,55.3,-8.5,54.6,-10,54.2,-9.8,52,-10.3,51.8,-8.5,51.6,-6.3,52.2],
    // Сицилия, Сардиния-Корсика, Шпицберген, Новая Земля
    [12.4,37.9,15.6,38.3,15,36.7],
    [8.4,39,9.6,39.1,9.8,41,9.4,43,8.6,42.5,8.2,40.6],
    [11,78.5,16,80,27,80.2,21,78,16,76.6],
    [52,71.5,55,70.5,58,70.8,57,72.5,60.5,75.5,68,76.8,64,76.2,56,73.3],
    // Япония, Сахалин, Тайвань, Хайнань, Шри-Ланка
    [130,31,131.5,31.5,132,33.5,135,33.5,137,34.5,139.8,35,140.8,36,141,38.3,142,39.5,141.4,41.4,140,40.5,139.9,38,138.5,37.3,136.8,37.2,135.5,35.6,133,35.5,131,34.4,129.6,33.3],
    [140,41.5,141.5,42.5,143.5,42,145.5,43.3,144,44,141.8,45.5,141.5,43.2,140,42.5],
    [142,46,143.5,46.5,143,49,144.5,49,143,53,142.5,54.3,142,51.5],
    [120.2,22.6,121,22,121.9,25,121.5,25.3,120.1,23.5],
    [108.6,19,110,20.1,111,19.6,109.5,18.2],
    [79.8,6.5,80,9.8,81.4,8.5,81.8,7,80.5,5.9],
    // Филиппины, Индонезия, Новая Гвинея
    [120,18.5,122.2,18.5,122,16,124,13,121.5,13.8,120.5,14.5,119.8,16],
    [122,7,125.5,9.8,126.5,7.5,125.5,5.8,124,6.5],
    [109,1.5,109.8,-1,110.5,-3,114,-3.5,116.5,-3,116,-1,118,1,119,5,117.5,7,116,6.5,113.5,4,111,2],
    [95.3,5.6,97.5,5.2,100.3,2.2,103.7,-0.8,106,-3,105.8,-5.8,104.5,-5.9,102,-4,100.3,-0.8,98.6,1.8],
    [105.2,-6.8,106,-5.9,108.3,-6.2,110.4,-6.9,112.5,-6.8,114.5,-7.8,114.4,-8.7,110,-8.2,106.5,-7.4],
    [119.4,-5.5,120.4,-5.5,121,-2.7,123.3,-0.8,121,1.2,125,1.5,120.1,0.5,119.7,-2],
    [131,-1,134,-0.9,138,-1.6,141,-2.6,145,-4.5,147.5,-6,148,-8,150.5,-10.5,147,-10,144.5,-7.7,143,-9,141,-9.1,138.5,-8.3,138,-5.5,135,-4.4,132,-2.5],
    // Австралия, Тасмания, Новая Зеландия
    [113.5,-22,114,-26.5,115,-30,115,-33.5,117.8,-35.1,121,-33.9,124,-33,126,-32.3,129,-31.6,131.5,-31.5,134,-32.6,135.8,-34.8,137.6,-33,138.5,-34.8,139.6,-37,141,-38.3,144,-38.3,146.4,-39.1,148,-37.8,150,-37.5,151.2,-33.9,153.1,-30.5,153.2,-26,150.8,-22.5,149,-20.5,146.3,-18.9,145.4,-15,143.5,-14,142.5,-10.8,141.6,-12.8,141.5,-17,140.5,-17.6,139,-16.8,136.7,-15.8,136,-12.3,132.5,-11.4,131,-12.3,129.5,-14.9,127,-13.8,125,-15,122.2,-17.3,121,-19.5,118.5,-20.3,116.5,-20.7,114,-21.8],
    [144.6,-40.7,148.3,-40.9,148,-43.2,146.8,-43.6,145.2,-42.2],
    [172.7,-34.5,174.5,-35.8,175.8,-37,178.5,-37.7,177,-39.3,176,-41.3,174.7,-41.3,173.8,-39.2,174.6,-37.5],
    [172.7,-40.5,174.3,-41.5,173,-43.8,171.2,-44.5,169,-46.6,166.5,-46,168,-44.1,170.5,-43],
    // Антарктида
    [-180,-90,180,-90,180,-71,160,-70,140,-66.5,110,-66,90,-66.5,60,-67,30,-69.5,0,-70,-30,-76,-50,-77,-60,-73,-58,-64,-63,-64.5,-66,-68,-75,-71.5,-100,-73,-130,-75,-160,-78.5,-180,-77]
  ];
  // водоёмы внутри суши
  var HOLES = [
    [47,44.5,49.5,46.5,53,47,53.5,45,51,44.5,52.5,42,54,40.5,53,37.3,50.5,37,49,38,49.5,40.5,48,42]
  ];
  // рынки, которые подсвечиваются лаймом (очень грубо, на уровне точек)
  var FOCUS = [
    // Россия
    [28,56,28,60,30,69.5,33,69.5,45,68.5,60,70,80,74,110,78,140,73,180,70,190,66,163,55,141,53,135,43,131,42.5,127,50,120,53,109,49.5,98,51,87,49,80,51,70,55,61,54,55,51,47,49.5,48,46.5,47.7,41.5,40,43.5,37,46,40,48,38,50,35,52,32,53,31.5,56],
    // Китай
    [73.5,39.5,80,43,83,47,87.5,49,91,46.5,96,43,105,41.8,111,43.5,116,45.5,119.5,47.5,116,49.8,120,52.5,125.5,53,127,50,131,47.8,135,48.4,134,45,131,42.8,129.5,42.5,124.3,39.9,121.5,39,118,39,119,37.5,122.5,37,120,35,121.9,31,119.6,26,117.5,23.7,114.2,22.3,110.5,21.2,108,21.6,106.5,22.5,105.5,23.3,101.5,22.5,98,24,97.5,28.3,92,27.8,88.7,28,86,27.9,81,30,79,32.5,78.5,35.5,75,37.2],
    [120.2,22.6,121,22,121.9,25,121.5,25.3,120.1,23.5],
    [108.6,19,110,20.1,111,19.6,109.5,18.2],
    // Саудовская Аравия
    [36.5,29.4,38,31.5,42,31.2,44.7,29.2,46.5,29.1,48.3,28,50.2,26.2,50.8,24.7,52,23.9,55.5,22.7,55,20,52,19,49,18.6,46.5,17.3,43.3,17.4,42.7,16.5,40.8,19.6,39,22,38.4,24.2,37,26,35.1,28.2],
    // Иран
    [44,39.4,48,38.5,49,38,50.5,37,53,37.3,54,37.4,57,38.2,60.5,36.6,61.2,35.6,60.8,34.3,61,31.5,62.5,29.4,63.3,26.6,61.6,25.2,57.3,25.7,56.4,27,54,26.7,51.5,27.9,50.2,30,48.5,30,48,31.2,46,33,45.5,34.5,45.3,36,44.2,37.3]
  ];
  // страны, с которыми идут переговоры: мягкий лайм (тоже на уровне точек)
  var FOCUS_SOFT = [
    // Пакистан
    [61,25.1,66.6,25.4,68.5,23.7,71.1,24.4,70,28,73.5,30.6,74.6,31.9,75.4,32.5,74.5,34.8,77.5,35.6,75.5,37,71.5,36.8,71,34.5,69.5,33.4,69.3,31.2,66.6,29.6,62,29.5,60.9,27],
    // Катар
    [50.7,24.4,51.7,24.5,51.7,26.2,51.1,26.2],
    // Индонезия: Суматра, Ява, Калимантан, Сулавеси
    [95.3,5.6,97.5,5.2,100.3,2.2,103.7,-0.8,106,-3,105.8,-5.8,104.5,-5.9,102,-4,100.3,-0.8,98.6,1.8],
    [105.2,-6.8,106,-5.9,108.3,-6.2,110.4,-6.9,112.5,-6.8,114.5,-7.8,114.4,-8.7,110,-8.2,106.5,-7.4],
    [108.6,1.2,109.8,-1,110.5,-3,114,-3.5,116.5,-3,116,-1,118,1,117.8,4.2,115.5,4.2,114,1.5,111,1.2],
    [119.4,-5.5,120.4,-5.5,121,-2.7,123.3,-0.8,121,1.2,125,1.5,120.1,0.5,119.7,-2]
  ];

  var CITIES = {
    moscow:    [37.62, 55.75],
    qingdao:   [120.38, 36.07],
    fuzhou:    [119.30, 26.08],
    xiamen:    [118.09, 24.48],
    riyadh:    [46.72, 24.71],
    tehran:    [51.39, 35.69],
    islamabad: [73.05, 33.69],
    doha:      [51.53, 25.29],
    jakarta:   [106.85, -6.21]
  };
  // этапы истории: −1 — Москва (дом), 0 — презентовали в Китае, 1 — пилоты, 2 — переговоры
  var STAGE = { moscow: -1, qingdao: 0, fuzhou: 0, xiamen: 0, riyadh: 1, tehran: 1, islamabad: 2, doha: 2, jakarta: 2 };
  // точки привязки подписей: города + «Китай» между Фуцзянью и Циндао
  var ANCHORS = { china: [119.6, 31.2] };
  Object.keys(CITIES).forEach(function (k) { ANCHORS[k] = CITIES[k]; });
  ANCHORS.china.stage = 0;
  // дуги: откуда, куда, этап. Москва → Китай → пилоты и переговоры
  var ROUTES = [
    ['moscow', 'qingdao', 0], ['moscow', 'fuzhou', 0],
    ['fuzhou', 'riyadh', 1], ['qingdao', 'tehran', 1],
    ['qingdao', 'islamabad', 2], ['fuzhou', 'doha', 2], ['fuzhou', 'jakarta', 2]
  ];
  // мягкая подсветка: столицы стран ШОС и БРИКС (без подписей — только ореол)
  var BLOC = [[116.4,39.9],[77.2,28.6],[-47.9,-15.8],[28.2,-25.7],[71.4,51.1],[69.2,41.3],[74.6,42.9],[68.8,38.6],[27.6,53.9],[31.2,30],[38.7,9],[54.4,24.5]];

  /* ---------- геометрия ---------- */
  function inPoly(x, y, p) {
    var inside = false;
    for (var i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      var xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function inAny(list, lon, lat) {
    for (var k = 0; k < list.length; k++) {
      if (inPoly(lon, lat, list[k]) || inPoly(lon + 360, lat, list[k])) return true;
    }
    return false;
  }
  function isLand(lon, lat) { return inAny(LAND, lon, lat) && !inAny(HOLES, lon, lat); }

  var D2R = Math.PI / 180;
  function toVec(lon, lat, r) {
    r = r || 1;
    var la = lat * D2R, lo = lon * D2R, c = Math.cos(la);
    return [r * c * Math.sin(lo), r * Math.sin(la), r * c * Math.cos(lo)];
  }
  function slerp(a, b, t) {
    var dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    var w = Math.acos(Math.max(-1, Math.min(1, dot))), s = Math.sin(w);
    if (s < 1e-6) return a.slice();
    var k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s;
    return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
  }

  // точки сферы (спираль Фибоначчи) → суша / океан
  var dotCache = {};
  function buildDots(n) {
    if (dotCache[n]) return dotCache[n];
    var out = [], ga = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < n; i++) {
      var y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), th = ga * i;
      var x = Math.cos(th) * r, z = Math.sin(th) * r;
      var lat = Math.asin(y) / D2R, lon = Math.atan2(x, z) / D2R;
      var kind;
      if (isLand(lon, lat)) kind = inAny(FOCUS, lon, lat) ? 2 : (inAny(FOCUS_SOFT, lon, lat) ? 3 : 1);
      else if (i % 7 === 0) kind = 0; else continue;
      out.push(x, y, z, kind, ((i * 2654435761) % 1000) / 1000);
    }
    dotCache[n] = new Float32Array(out);
    return dotCache[n];
  }
  function arcPoint(a, b, h, t) {
    var p = slerp(a, b, t), e = 1.004 + h * Math.sin(Math.PI * t);
    return [p[0] * e, p[1] * e, p[2] * e];
  }
  function arcHeight(a, b, stage) {
    var ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
    return (0.05 + ang * 0.2) * (stage === 0 ? 1.18 : 1);
  }
  function buildArcs(steps) {
    var out = [];
    ROUTES.forEach(function (rt, ri) {
      var a = toVec(CITIES[rt[0]][0], CITIES[rt[0]][1]), b = toVec(CITIES[rt[1]][0], CITIES[rt[1]][1]);
      var h = arcHeight(a, b, rt[2]);
      for (var i = 0; i <= steps; i++) {
        var t = i / steps, p = arcPoint(a, b, h, t);
        out.push(p[0], p[1], p[2], t, ri, rt[2]);
      }
    });
    return new Float32Array(out);
  }
  var CITY_KEYS = Object.keys(CITIES);
  // вид маркера: 0 — дом, 1 — пилот, 2 — ореол ШОС/БРИКС, 3 — китайский хаб, 4 — переговоры
  function markerKind(k) { var s = STAGE[k]; return s < 0 ? 0 : (s === 0 ? 3 : (s === 1 ? 1 : 4)); }
  function buildMarkers() {
    var out = [];
    CITY_KEYS.forEach(function (k, i) {
      var p = toVec(CITIES[k][0], CITIES[k][1], 1.006);
      out.push(p[0], p[1], p[2], markerKind(k), i * 0.37 % 1, STAGE[k]);
    });
    BLOC.forEach(function (c, i) {
      var p = toVec(c[0], c[1], 1.004);
      out.push(p[0], p[1], p[2], 2, i * 0.29 % 1, -2);
    });
    return new Float32Array(out);
  }

  /* ---------- шейдеры ---------- */
  var COMMON = [
    'uniform mat3 u_rot; uniform float u_cam; uniform float u_k; uniform vec2 u_res; uniform vec2 u_c; uniform float u_r;',
    'vec3 viewPos(vec3 p){ return u_rot * p; }',
    'vec4 project(vec3 v){',
    '  float d = u_cam - v.z; vec2 s = v.xy * u_k / d;',
    '  vec2 px = vec2(u_c.x + s.x * u_r, u_c.y - s.y * u_r);',
    '  return vec4(px.x / u_res.x * 2.0 - 1.0, 1.0 - px.y / u_res.y * 2.0, 0.0, 1.0);',
    '}',
    'float persp(vec3 v){ return u_k / (u_cam - v.z); }',
    'float hidden(vec3 v){ return (v.z < 0.0 && length(v.xy) < 0.985) ? 1.0 : 0.0; }',
    // насколько этап выделен: выбранный — ярко, пройденные — приглушённо, будущие — почти скрыты
    'float selOf(float st, float cur){ if (cur < -0.5 || st < -0.5) return 1.0; if (abs(st - cur) < 0.5) return 1.0; return st < cur ? 0.55 : 0.16; }',
    'float revOf(float st, vec3 rv){ return st < -0.5 ? 1.0 : (st < 0.5 ? rv.x : (st < 1.5 ? rv.y : rv.z)); }'
  ].join('\n');

  var DOT_VS = [
    'attribute vec3 a_pos; attribute float a_kind; attribute float a_rnd;',
    'uniform float u_size; uniform float u_time; uniform float u_hl; uniform float u_stage;',
    COMMON,
    'varying vec4 v_col;',
    'void main(){',
    '  vec3 v = viewPos(a_pos);',
    '  gl_Position = project(v);',
    '  float face = smoothstep(-0.25, 0.45, v.z);',
    '  vec3 cream = vec3(0.929, 0.914, 0.882); vec3 lime = vec3(0.875, 0.973, 0.404);',
    '  float tw = 0.85 + 0.15 * sin(u_time * 1.3 + a_rnd * 40.0);',
    '  float a; vec3 c; float sz = 1.0;',
    '  if (a_kind < 0.5) { a = 0.10; c = cream; sz = 0.7; }',
    '  else if (a_kind < 1.5) { a = 0.55 * tw; c = cream; }',
    '  else if (a_kind < 2.5) { a = (0.75 + 0.25 * u_hl) * tw; c = lime; sz = 1.15; }',
    '  else { float on = abs(u_stage - 2.0) < 0.5 ? 1.0 : 0.0; a = (0.42 + 0.45 * on) * tw; c = mix(cream, lime, 0.7 + 0.3 * on); sz = 1.05; }',
    '  a *= mix(0.07, 1.0, face);',
    '  v_col = vec4(c * a, a);',
    '  gl_PointSize = max(1.0, u_size * sz * persp(v));',
    '}'
  ].join('\n');
  var DOT_FS = [
    'precision mediump float; varying vec4 v_col;',
    'void main(){ float r = length(gl_PointCoord - 0.5); float m = smoothstep(0.5, 0.3, r); gl_FragColor = v_col * m; }'
  ].join('\n');

  var ARC_VS = [
    'attribute vec3 a_pos; attribute float a_t; attribute float a_route; attribute float a_stage;',
    'uniform float u_size; uniform float u_time; uniform float u_static; uniform float u_stage; uniform vec3 u_rev; uniform vec3 u_flash;',
    COMMON,
    'varying vec4 v_col; varying float v_soft;',
    'void main(){',
    '  vec3 v = viewPos(a_pos);',
    '  gl_Position = project(v);',
    '  float rev = revOf(a_stage, u_rev);',
    '  float shown = a_t <= rev ? 1.0 : 0.0;',
    '  float front = rev < 1.0 ? smoothstep(0.09, 0.0, rev - a_t) * shown : 0.0;',
    // «комета» по дугам выбранного этапа (клик по шагу истории)
    '  float fl = revOf(a_stage, u_flash);',
    '  if (a_stage > -0.5 && fl > 0.0 && fl < 1.0) front = max(front, smoothstep(0.14, 0.0, abs(fl - a_t)) * shown);',
    '  float head = fract(u_time * (a_stage < 0.5 ? 0.2 : 0.15) + a_route * 0.23) * 1.5;',
    '  float d = head - a_t;',
    '  float trail = (d >= 0.0 && d < 0.4) ? pow(1.0 - d / 0.4, 2.0) : 0.0;',
    '  trail *= 1.0 - u_static;',
    '  vec3 lime = vec3(0.875, 0.973, 0.404); vec3 hot = vec3(1.0, 1.0, 0.86); vec3 cream = vec3(0.93, 0.91, 0.88);',
    '  float base; float sz; vec3 c; v_soft = 0.0;',
    '  if (a_stage < 0.5) { base = 0.2 + 0.12 * u_static; sz = 2.6; c = mix(lime, hot, 0.2); v_soft = 1.0; trail *= 0.55; }',
    '  else if (a_stage < 1.5) { base = 0.5 + 0.15 * u_static; sz = 1.25; c = lime; }',
    '  else {',
    '    float dash = step(0.45, fract(a_t * 18.0 - u_time * 0.6 * (1.0 - u_static)));',
    '    float pulse = 1.0 - 0.3 * (0.5 + 0.5 * sin(u_time * 2.2 + a_route)) * (1.0 - u_static);',
    '    base = 0.5 * dash * pulse; sz = 1.1; c = mix(lime, cream, 0.22); trail *= dash * 0.5;',
    '  }',
    '  float a = (base + trail * 0.9 + front * 0.9) * selOf(a_stage, u_stage) * shown;',
    '  a *= 1.0 - 0.85 * hidden(v);',
    '  v_col = vec4(mix(c, hot, trail * 0.6) * a, a);',
    '  gl_PointSize = u_size * sz * (1.0 + trail * 1.1 + front * 1.6) * persp(v);',
    '}'
  ].join('\n');
  var ARC_FS = [
    'precision mediump float; varying vec4 v_col; varying float v_soft;',
    'void main(){',
    '  float r = length(gl_PointCoord - 0.5) * 2.0;',
    '  float hard = smoothstep(1.0, 0.6, r);',
    '  float g = smoothstep(1.0, 0.0, r); float soft = g * g * 0.5 + smoothstep(0.42, 0.18, r) * 0.9;',
    '  gl_FragColor = v_col * mix(hard, soft, v_soft);',
    '}'
  ].join('\n');

  var MK_VS = [
    'attribute vec3 a_pos; attribute float a_kind; attribute float a_phase; attribute float a_stage;',
    'uniform float u_size; uniform float u_time; uniform float u_stage; uniform vec3 u_rev;',
    COMMON,
    'varying float v_kind; varying float v_ring; varying float v_alpha; varying float v_act;',
    'void main(){',
    '  vec3 v = viewPos(a_pos);',
    '  gl_Position = project(v);',
    '  v_kind = a_kind;',
    '  v_act = (u_stage > -0.5 && abs(a_stage - u_stage) < 0.5) ? 1.0 : 0.0;',
    '  float halo = (a_kind > 1.5 && a_kind < 2.5) ? 1.0 : 0.0;',
    '  v_ring = fract(u_time * (halo > 0.5 ? 0.25 : (a_kind > 3.5 ? 0.4 : 0.55)) + a_phase);',
    '  float appear = halo > 0.5 ? 1.0 : smoothstep(0.82, 1.0, revOf(a_stage, u_rev));',
    '  float sel = halo > 0.5 ? 1.0 : selOf(a_stage, u_stage);',
    '  v_alpha = (1.0 - 0.92 * hidden(v)) * smoothstep(-0.3, 0.2, v.z + 0.3) * appear * max(sel, 0.3);',
    '  float s = a_kind < 0.5 ? 1.25 : (a_kind < 1.5 ? 1.05 : (a_kind < 2.5 ? 0.8 : (a_kind < 3.5 ? 1.7 : 0.95)));',
    '  gl_PointSize = u_size * s * (0.6 + 0.4 * appear) * (1.0 + 0.35 * v_act) * persp(v);',
    '}'
  ].join('\n');
  var MK_FS = [
    'precision mediump float;',
    'varying float v_kind; varying float v_ring; varying float v_alpha; varying float v_act;',
    'void main(){',
    '  float r = length(gl_PointCoord - 0.5) * 2.0;',
    '  vec3 lime = vec3(0.875, 0.973, 0.404); vec3 cream = vec3(0.98, 0.973, 0.953);',
    '  float a = 0.0; vec3 c = lime;',
    '  if (v_kind > 1.5 && v_kind < 2.5) {',
    '    float halo = smoothstep(1.0, 0.0, r) * 0.22;',
    '    float ring = smoothstep(0.08, 0.0, abs(r - v_ring)) * (1.0 - v_ring) * 0.35;',
    '    a = halo + ring + smoothstep(0.14, 0.08, r) * 0.6;',
    '  } else if (v_kind > 3.5) {',
    // переговоры: полый пульсирующий круг, мягче
    '    float ring = smoothstep(0.06, 0.0, abs(r - 0.2)) * 0.85;',
    '    float pulse = smoothstep(0.05, 0.0, abs(r - (0.2 + v_ring * 0.75))) * (1.0 - v_ring) * (0.45 + 0.4 * v_act);',
    '    a = ring + pulse + smoothstep(0.08, 0.04, r) * 0.6;',
    '    c = mix(lime, cream, 0.35);',
    '  } else if (v_kind > 2.5) {',
    // китайский хаб: яркое ядро, сильное свечение, две волны
    '    float core = smoothstep(0.12, 0.07, r);',
    '    float glow = smoothstep(0.95, 0.0, r); glow = glow * glow * 0.6;',
    '    float r2 = fract(v_ring + 0.5);',
    '    float w1 = smoothstep(0.045, 0.0, abs(r - (0.14 + v_ring * 0.84))) * (1.0 - v_ring);',
    '    float w2 = smoothstep(0.045, 0.0, abs(r - (0.14 + r2 * 0.84))) * (1.0 - r2);',
    '    a = core + glow + (w1 + w2) * 0.85;',
    '    c = mix(lime, cream, core * 0.8);',
    '  } else {',
    '    float core = smoothstep(0.16, 0.1, r);',
    '    float glow = smoothstep(0.6, 0.0, r) * 0.35;',
    '    float ring = smoothstep(0.06, 0.0, abs(r - (0.18 + v_ring * 0.8))) * (1.0 - v_ring);',
    '    a = core + glow + ring * (0.8 + 0.4 * v_act);',
    '    c = mix(lime, cream, core * (v_kind < 0.5 ? 1.0 : 0.4));',
    '  }',
    '  a *= v_alpha;',
    '  gl_FragColor = vec4(c * a, a);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }
  function bindAttrs(gl, prog, buf, layout) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    var stride = 0; layout.forEach(function (l) { stride += l[1]; });
    var off = 0;
    layout.forEach(function (l) {
      var loc = gl.getAttribLocation(prog.p, l[0]);
      if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, l[1], gl.FLOAT, false, stride * 4, off * 4); }
      off += l[1];
    });
    return stride;
  }
  function unbindAttrs(gl, prog, layout) {
    layout.forEach(function (l) { var loc = gl.getAttribLocation(prog.p, l[0]); if (loc >= 0) gl.disableVertexAttribArray(loc); });
  }

  function rotMat(yaw, pitch) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // column-major Rx(pitch) * Ry(yaw)
    return new Float32Array([cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
  }
  function applyRot(m, p) {
    return [m[0] * p[0] + m[3] * p[1] + m[6] * p[2], m[1] * p[0] + m[4] * p[1] + m[7] * p[2], m[2] * p[0] + m[5] * p[1] + m[8] * p[2]];
  }
  function wrapNear(target, current) {
    var d = target - current;
    d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    return current + d;
  }

  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var CAM = 4.2;
  var KPROJ = Math.sqrt(CAM * CAM - 1); // силуэт сферы проецируется ровно в радиус r

  function supported() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  /* ---------- статичный SVG-фолбэк ---------- */
  function svgFallback(host, opts) {
    var NS = 'http://www.w3.org/2000/svg', S = 600, R = 250, C = 300;
    var view = opts.view || [78, 32];
    var m = rotMat(-view[0] * D2R, view[1] * D2R);
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + S + ' ' + S);
    svg.setAttribute('class', 'globe-svg');
    svg.setAttribute('aria-hidden', 'true');
    var parts = ['<defs><radialGradient id="gsg" cx="50%" cy="45%" r="55%"><stop offset="0" stop-color="#23231E"/><stop offset="1" stop-color="#151512"/></radialGradient></defs>',
      '<circle cx="' + C + '" cy="' + C + '" r="' + R + '" fill="url(#gsg)" stroke="rgba(223,248,103,.25)"/>'];
    var dots = buildDots(9000);
    for (var i = 0; i < dots.length; i += 5) {
      if (dots[i + 3] < 0.5) continue;
      var v = applyRot(m, [dots[i], dots[i + 1], dots[i + 2]]);
      if (v[2] < 0.05) continue;
      var hl = dots[i + 3] > 1.5;
      parts.push('<circle cx="' + (C + v[0] * R).toFixed(1) + '" cy="' + (C - v[1] * R).toFixed(1) + '" r="' + (hl ? 2.6 : 2.1) + '" fill="' + (hl ? (dots[i + 3] > 2.5 ? 'rgba(223,248,103,.6)' : '#DFF867') : 'rgba(237,233,225,.55)') + '"/>');
    }
    var STYLE = [' stroke-width="4" opacity=".95"', ' stroke-width="2.2" opacity=".85"', ' stroke-width="1.6" stroke-dasharray="5 5" opacity=".6"'];
    ROUTES.forEach(function (rt) {
      var a = toVec(CITIES[rt[0]][0], CITIES[rt[0]][1]), b = toVec(CITIES[rt[1]][0], CITIES[rt[1]][1]), h = arcHeight(a, b, rt[2]);
      var d = '';
      for (var j = 0; j <= 48; j++) {
        var w = applyRot(m, arcPoint(a, b, h, j / 48));
        d += (j ? 'L' : 'M') + (C + w[0] * R).toFixed(1) + ' ' + (C - w[1] * R).toFixed(1);
      }
      parts.push('<path d="' + d + '" fill="none" stroke="#DFF867" stroke-linecap="round"' + STYLE[rt[2]] + '/>');
    });
    CITY_KEYS.forEach(function (k) {
      var w = applyRot(m, toVec(CITIES[k][0], CITIES[k][1]));
      if (w[2] < 0) return;
      var s = STAGE[k];
      parts.push('<circle cx="' + (C + w[0] * R).toFixed(1) + '" cy="' + (C - w[1] * R).toFixed(1) + '" r="' + (s < 0 ? 7 : s === 0 ? 8 : 5) + '" fill="' + (s === 2 ? 'none' : '#FAF8F3') + '" stroke="#DFF867" stroke-width="3"/>');
    });
    svg.innerHTML = parts.join('');
    host.classList.add('is-fallback');
    host.appendChild(svg);
    return { focus: function () {}, setActive: function () {}, setStage: function () {}, reveal: function () {}, destroy: function () { svg.remove(); } };
  }

  /* ---------- сам глобус ---------- */
  function create(canvas, opts) {
    opts = opts || {};
    var host = canvas.parentNode;
    var gl = null;
    try {
      gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' }) ||
        canvas.getContext('experimental-webgl');
    } catch (e) { gl = null; }
    if (!gl) { canvas.style.display = 'none'; return svgFallback(host, opts); }

    var small = Math.min(window.innerWidth, window.innerHeight) < 700;
    var progDot, progArc, progMk;
    try {
      progDot = program(gl, DOT_VS, DOT_FS);
      progArc = program(gl, ARC_VS, ARC_FS);
      progMk = program(gl, MK_VS, MK_FS);
    } catch (err) {
      canvas.style.display = 'none';
      return svgFallback(host, opts);
    }

    var dotData = buildDots(opts.density || (small ? 11000 : 20000));
    var arcData = buildArcs(small ? 120 : 190);
    var mkData = buildMarkers();
    var dotBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf); gl.bufferData(gl.ARRAY_BUFFER, dotData, gl.STATIC_DRAW);
    var arcBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, arcBuf); gl.bufferData(gl.ARRAY_BUFFER, arcData, gl.STATIC_DRAW);
    var mkBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, mkBuf); gl.bufferData(gl.ARRAY_BUFFER, mkData, gl.STATIC_DRAW);
    var L_DOT = [['a_pos', 3], ['a_kind', 1], ['a_rnd', 1]];
    var L_ARC = [['a_pos', 3], ['a_t', 1], ['a_route', 1], ['a_stage', 1]];
    var L_MK = [['a_pos', 3], ['a_kind', 1], ['a_phase', 1], ['a_stage', 1]];

    var view = opts.view || [78, 32];
    var st = {
      yaw: -view[0] * D2R, pitch: view[1] * D2R * 0.8,
      homeYaw: -view[0] * D2R, homePitch: view[1] * D2R * 0.8,
      tYaw: null, tPitch: null, vx: 0, vy: 0, tiltX: 0, tiltY: 0, tTiltX: 0, tTiltY: 0,
      dragging: false, lastX: 0, lastY: 0, holdUntil: 0, stage: -1, hl: 0
    };
    // появление дуг по этапам: время старта каждого этапа (мс), до первого показа — бесконечность
    var REV_MS = 1300;
    var revStart = [Infinity, Infinity, Infinity];
    var flashStart = [-Infinity, -Infinity, -Infinity];
    var W = 0, H = 0, dpr = 1, running = false, visible = true, raf = 0, t0 = performance.now(), lastT = t0;
    var labels = opts.labels ? Array.prototype.slice.call(opts.labels.querySelectorAll('[data-city]')) : [];

    function revAt(now) {
      if (REDUCED) return [1, 1, 1];
      return revStart.map(function (s) { return Math.max(0, Math.min(1, (now - s) / REV_MS)); });
    }
    function startReveal(now) {
      revStart = [now + 250, now + 250 + REV_MS * 0.85, now + 250 + REV_MS * 1.7];
    }

    function resize() {
      var rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, Math.round(rect.width * dpr)); H = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      host.style.setProperty('--gr', (layout().r / dpr).toFixed(1) + 'px');
      requestFrame();
    }

    function layout() {
      var f = opts.fill || 0.4;
      return { cx: W / 2, cy: H / 2, r: Math.min(W, H) * f };
    }

    function setCommon(prog, m, L, time) {
      gl.useProgram(prog.p);
      gl.uniformMatrix3fv(prog.u.u_rot, false, m);
      gl.uniform1f(prog.u.u_cam, CAM);
      gl.uniform1f(prog.u.u_k, KPROJ);
      gl.uniform2f(prog.u.u_res, W, H);
      gl.uniform2f(prog.u.u_c, L.cx, L.cy);
      gl.uniform1f(prog.u.u_r, L.r);
      if (prog.u.u_time) gl.uniform1f(prog.u.u_time, time);
      if (prog.u.u_stage) gl.uniform1f(prog.u.u_stage, st.stage);
    }

    var revNow = [0, 0, 0];
    function draw(now) {
      var time = REDUCED ? 3.2 : (now - t0) / 1000;
      var L = layout();
      var m = rotMat(st.yaw + st.tiltX, st.pitch + st.tiltY);
      revNow = revAt(now);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);

      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      setCommon(progDot, m, L, time);
      gl.uniform1f(progDot.u.u_size, L.r * 0.0085);
      gl.uniform1f(progDot.u.u_hl, st.hl);
      bindAttrs(gl, progDot, dotBuf, L_DOT);
      gl.drawArrays(gl.POINTS, 0, dotData.length / 5);
      unbindAttrs(gl, progDot, L_DOT);

      gl.blendFunc(gl.ONE, gl.ONE);
      if (opts.arcs !== false) {
        setCommon(progArc, m, L, time);
        gl.uniform1f(progArc.u.u_size, L.r * 0.0095);
        gl.uniform1f(progArc.u.u_static, REDUCED ? 1 : 0);
        gl.uniform3f(progArc.u.u_rev, revNow[0], revNow[1], revNow[2]);
        var fl = REDUCED ? [0, 0, 0] : flashStart.map(function (s) { return Math.max(0, Math.min(1, (now - s) / 1100)); });
        gl.uniform3f(progArc.u.u_flash, fl[0], fl[1], fl[2]);
        bindAttrs(gl, progArc, arcBuf, L_ARC);
        gl.drawArrays(gl.POINTS, 0, arcData.length / 6);
        unbindAttrs(gl, progArc, L_ARC);
      }
      setCommon(progMk, m, L, time);
      gl.uniform1f(progMk.u.u_size, L.r * 0.1);
      gl.uniform3f(progMk.u.u_rev, revNow[0], revNow[1], revNow[2]);
      bindAttrs(gl, progMk, mkBuf, L_MK);
      gl.drawArrays(gl.POINTS, 0, mkData.length / 6);
      unbindAttrs(gl, progMk, L_MK);

      // HTML-подписи городов: видны, когда до города «дошла» дуга
      if (labels.length) {
        var cssR = L.r / dpr, cx = L.cx / dpr, cy = L.cy / dpr;
        for (var i = 0; i < labels.length; i++) {
          var key = labels[i].getAttribute('data-city'), c = ANCHORS[key];
          if (!c) continue;
          var v = applyRot(m, toVec(c[0], c[1], 1.01));
          var k = KPROJ / (CAM - v[2]);
          var x = cx + v[0] * k * cssR, y = cy - v[1] * k * cssR;
          var sIdx = key === 'china' ? 0 : STAGE[key];
          var ap = sIdx < 0 ? 1 : (revNow[sIdx] > 0.9 ? 1 : 0);
          var o = Math.max(0, Math.min(1, (v[2] + 0.05) * 4)) * ap;
          labels[i].style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
          labels[i].style.opacity = o.toFixed(2);
        }
      }
    }

    function revealing(now) {
      if (REDUCED) return false;
      if (revStart.some(function (s) { return s !== Infinity && now < s + REV_MS + 50; })) return true;
      return flashStart.some(function (s) { return now < s + 1150; });
    }
    function step(now) {
      raf = 0;
      var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      var settled = true;
      if (!st.dragging) {
        if (st.tYaw != null) {
          var k = 1 - Math.pow(0.002, dt);
          st.yaw += (st.tYaw - st.yaw) * k; st.pitch += (st.tPitch - st.pitch) * k;
          if (Math.abs(st.tYaw - st.yaw) + Math.abs(st.tPitch - st.pitch) > 0.001) settled = false;
          else if (now > st.holdUntil) { st.tYaw = null; }
        } else {
          if (Math.abs(st.vx) + Math.abs(st.vy) > 0.0002) {
            st.yaw += st.vx; st.pitch += st.vy; st.vx *= 0.94; st.vy *= 0.94; settled = false;
          }
          if (!REDUCED && opts.autorotate !== false && now > st.holdUntil) {
            // мягкое покачивание вокруг «домашнего» вида: дуги остаются в кадре
            var target = st.homeYaw + Math.sin((now - t0) / 1000 * 0.12) * (opts.sway != null ? opts.sway : 0.55);
            st.yaw += (wrapNear(target, st.yaw) - st.yaw) * Math.min(1, dt * 0.6);
            st.pitch += (st.homePitch - st.pitch) * Math.min(1, dt * 0.4);
          }
        }
        st.pitch = Math.max(-1.1, Math.min(1.1, st.pitch));
      }
      st.tiltX += (st.tTiltX - st.tiltX) * Math.min(1, dt * 4);
      st.tiltY += (st.tTiltY - st.tiltY) * Math.min(1, dt * 4);
      if (Math.abs(st.tTiltX - st.tiltX) + Math.abs(st.tTiltY - st.tiltY) > 0.0005) settled = false;
      if (revealing(now)) settled = false;
      draw(now);
      if (running && visible && (!REDUCED || !settled || st.dragging)) requestFrame();
    }
    function requestFrame() { if (!raf && W) raf = requestAnimationFrame(step); }

    /* ввод: перетаскивание + лёгкий наклон за курсором */
    if (opts.interactive !== false) {
      canvas.addEventListener('pointerdown', function (e) {
        st.dragging = true; st.lastX = e.clientX; st.lastY = e.clientY; st.vx = st.vy = 0; st.tYaw = null;
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        host.classList.add('is-dragging');
        requestFrame();
      });
      canvas.addEventListener('pointermove', function (e) {
        if (st.dragging) {
          var dx = e.clientX - st.lastX, dy = e.clientY - st.lastY;
          st.lastX = e.clientX; st.lastY = e.clientY;
          var s = 2.4 / Math.max(200, canvas.clientHeight);
          st.yaw += dx * s; st.pitch += dy * s; st.vx = dx * s; st.vy = dy * s;
          st.holdUntil = performance.now() + 2500;
          requestFrame();
        } else if (e.pointerType === 'mouse' && !REDUCED) {
          var r = canvas.getBoundingClientRect();
          st.tTiltX = ((e.clientX - r.left) / r.width - 0.5) * 0.25;
          st.tTiltY = ((e.clientY - r.top) / r.height - 0.5) * 0.18;
          requestFrame();
        }
      });
      var end = function () {
        if (!st.dragging) return;
        st.dragging = false; host.classList.remove('is-dragging');
        st.holdUntil = performance.now() + 2500; requestFrame();
      };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('pointerleave', function () { st.tTiltX = st.tTiltY = 0; requestFrame(); });
    }

    var io = new IntersectionObserver(function (en) {
      running = en[0].isIntersecting;
      if (running) {
        lastT = performance.now();
        if (revStart[0] === Infinity && !opts.manual) startReveal(lastT);
        requestFrame();
      }
    }, { rootMargin: '0px' });
    io.observe(canvas);
    function onVis() { visible = !document.hidden; if (visible) { lastT = performance.now(); requestFrame(); } }
    document.addEventListener('visibilitychange', onVis);
    var ro = window.ResizeObserver ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(canvas); else window.addEventListener('resize', resize);
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault(); running = false; canvas.style.display = 'none'; svgFallback(host, opts);
    });
    resize();
    host.classList.add('is-ready');

    var api = {
      focus: function (key) {
        var c = ANCHORS[key] || (Array.isArray(key) ? key : null);
        if (!c) return;
        st.tYaw = wrapNear(-c[0] * D2R, st.yaw);
        st.tPitch = Math.max(-1, Math.min(1, c[1] * D2R * 0.85));
        st.homeYaw = st.tYaw; st.homePitch = st.tPitch;
        st.vx = st.vy = 0;
        st.holdUntil = performance.now() + 7000;
        requestFrame();
      },
      // этап истории: −1 — все, 0 — Китай, 1 — пилоты, 2 — переговоры; replay — пустить «комету» по дугам этапа
      setStage: function (s, replay) {
        s = (s == null || isNaN(s)) ? -1 : Math.max(-1, Math.min(2, +s));
        st.stage = s; st.hl = s >= 0 ? 1 : 0;
        host.setAttribute('data-stage', String(s));
        if (replay && s >= 0 && !REDUCED) {
          var now = performance.now();
          if (now > revStart[s] + REV_MS) flashStart[s] = now;
        }
        requestFrame();
      },
      // проявить дуги этапов 0…n (для страницы, где дуги открываются по мере прокрутки)
      reveal: function (n) {
        var now = performance.now(), k = 0;
        for (var i = 0; i <= Math.min(2, n); i++) {
          if (revStart[i] === Infinity) { revStart[i] = now + 120 + k * REV_MS * 0.7; k++; }
        }
        requestFrame();
      },
      setActive: function (key) { api.setStage(key && STAGE[key] != null ? STAGE[key] : -1); },
      destroy: function () {
        io.disconnect(); if (ro) ro.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        if (raf) cancelAnimationFrame(raf);
      }
    };
    return api;
  }

  window.HMGlobe = { create: create, supported: supported, cities: CITIES, stages: STAGE };
})();
