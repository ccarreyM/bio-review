/* 卷面数据
   pct：得分率；est:true 表示该卷未记录总分，以"全对题比例"折算
   items：题量；full：全对题数；wrong：失分题数（以可还原的错题条目为准） */

window.PAPERS = [
  {
    id: 'p01', code: '植物 01', name: '植物学练习卷 01', subject: 'plant',
    date: '11.10', items: 20, full: 9, wrong: 11, score: null, max: null,
    pct: 45.0, est: true,
    scope: '组织系统 · 细胞壁 · 命名法规',
    note: '该卷未记录总分，45.0% 为全对题比例（9/20）折算。'
  },
  {
    id: 'c01', code: '细胞 01', name: '细胞生物学练习卷 01', subject: 'cell',
    date: '11.11', items: 29, full: 16, wrong: 13, score: 41.6, max: 58,
    pct: 71.7,
    scope: '细胞膜 · 膜蛋白 · 显微镜 · 细胞周期',
    note: '第一份细胞卷，13 题失分中 3 题为整题判反。'
  },
  {
    id: 'p02', code: '植物 02', name: '植物学练习卷 02', subject: 'plant',
    date: '11.11', items: 35, full: 12, wrong: 23, score: 35.8, max: 70,
    pct: 51.1,
    scope: '分生组织 · 维管组织 · 根',
    note: '35 题错 23 题，失分集中在分生组织来源与根的构造。'
  },
  {
    id: 'p02t', code: '植物 02 训练', name: '植物 02 · 错题定向训练', subject: 'plant',
    date: '11.12', items: 20, full: 13, wrong: 7, score: 32.0, max: 40,
    pct: 80.0,
    scope: '同一批考点的定向复练',
    note: '对照卷 02 的 51.1%，同批考点提升到 80.0%。'
  },
  {
    id: 'ct', code: '细胞训练', name: '细胞生物学 · 错题定向训练', subject: 'cell',
    date: '11.12', items: 20, full: 12, wrong: 8, score: 29.4, max: 40,
    pct: 73.5,
    scope: '与细胞卷 01 同一批考点',
    note: '整题判反从 3 题降到 1 题，但 8 题里仍有 7 题只差一个选项。'
  },
  {
    id: 'mix2', code: '双科复盘', name: '细胞 + 植物 双科复盘', subject: 'mix',
    date: '11.13', items: 40, full: 31, wrong: 9, score: 67.8, max: 80,
    pct: 84.8,
    scope: '双科各 20 题对照',
    note: '细胞 36/40（90.0%），植物 31.8/40（79.5%）。'
  },
  {
    id: 'mix1', code: '不定项', name: '错题不定项卷', subject: 'mix',
    date: '11.16', items: 20, full: 16, wrong: 4, score: 36.0, max: 40,
    pct: 90.0,
    scope: '双科混合不定项',
    note: '4 处失分里 3 处出在 D 项。'
  },
  {
    id: 'p03', code: '植物 03', name: '植物学练习卷 03', subject: 'plant',
    date: '11.23', items: 27, full: 8, wrong: 19, score: 24.4, max: 54,
    pct: 45.2,
    scope: '联赛真题改编 · 全模块',
    note: '5 题全判 F 交白卷，另有 3 题方向判反。'
  },
  {
    id: 'p04', code: '植物 04', name: '植物学练习卷 04', subject: 'plant',
    date: '11.23', items: 20, full: 10, wrong: 10, score: 26.0, max: 40,
    pct: 65.0,
    scope: '花与有性生殖 · 种子 · 传粉',
    note: '新模块首考，无一道归零，10 题全在细节层。'
  },
  {
    id: 'mix3', code: '综合复练', name: '错题综合复练 20 题', subject: 'mix',
    date: '11.25', items: 20, full: 17, wrong: 3, score: 36.2, max: 40,
    pct: 90.5,
    scope: '错题归档卡定向复练',
    note: '3 处失分全是"一项之差"，整题判反已消失。'
  },
  {
    id: 'p05', code: '植物 05', name: '植物学练习卷 05', subject: 'plant',
    date: '12.02', items: 30, full: 18, wrong: 12, score: 43.8, max: 60,
    pct: 73.0,
    scope: '藻类真菌地衣 · 种子幼苗 · 根尖 · 膜转运',
    note: '新范围首考。卷面另有 1 处分差无法逐题还原，故错题条目为 11 条。'
  },
  {
    id: 'c04', code: '细胞 04', name: '细胞生物学练习卷 04', subject: 'cell',
    date: '12.02', items: 17, full: 8, wrong: 9, score: 21.4, max: 34,
    pct: 62.9,
    scope: '膜转运 · 细胞器代谢 · 糖基化分选',
    note: '第 17 题五个选项全错，属坏题；剔出后为 21.4/32＝66.9%。'
  }
];

window.SUBJECT_LABEL = { plant: '植物学', cell: '细胞生物学', mix: '双科' };
