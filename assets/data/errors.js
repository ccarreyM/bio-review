/* 错题明细
   p: 卷 id | q: 题号 | you: 你的答案 | ans: 标准答案
   t: miss 漏选 / extra 多选 / both 漏+多 / dir 方向反 / blank 空白 / concept 概念
   k: 知识点 id | w: 一句话错因 */

window.ERRORS = [
  /* ---------- 植物 01 ---------- */
  { p:'p01', q:3,  you:'ACE',  ans:'ABCE', t:'miss',    k:'leaf',       w:'漏 B：海绵叶肉同样含叶绿体、能光合，只是数量少于栅栏组织。' },
  { p:'p01', q:4,  you:'ABD',  ans:'ABCD', t:'miss',    k:'vascular',   w:'漏 C：成熟筛管分子无核，但保留质膜与线粒体，是活细胞。' },
  { p:'p01', q:6,  you:'ABDE', ans:'ABE',  t:'extra',   k:'meristem',   w:'多 D：单子叶植物无维管形成层，不可能靠形成层增生木质部。' },
  { p:'p01', q:7,  you:'E',    ans:'AE',   t:'miss',    k:'dermal',     w:'漏 A：裸子植物同样能形成周皮；另把树皮范围记成了木栓形成层以外。' },
  { p:'p01', q:8,  you:'AC',   ans:'ACD',  t:'miss',    k:'ground',     w:'漏 D：形成层子细胞既可分化为射线薄壁，也可分化为木纤维、韧皮纤维。' },
  { p:'p01', q:9,  you:'FFFF', ans:'A',    t:'concept', k:'wall-pit',   w:'纹孔膜＝中胶层＋两侧初生壁；筛板连筛管—筛管，胞间连丝连筛管—伴胞。' },
  { p:'p01', q:13, you:'BD',   ans:'D',    t:'extra',   k:'dermal',     w:'多 B：表皮的保护靠角质层与气孔调节，不靠细胞壁木质化。' },
  { p:'p01', q:14, you:'ACD',  ans:'AC',   t:'extra',   k:'wall-pit',   w:'多 D：木质素是次生壁成分，初生壁经纬模型里没有它。' },
  { p:'p01', q:15, you:'AB',   ans:'ABD',  t:'miss',    k:'wall-pit',   w:'漏 D：细胞板形成早期有大量胼胝质沉积，用于稳定正在扩展的板。' },
  { p:'p01', q:19, you:'不清', ans:'A',    t:'blank',   k:'wall-pit',   w:'纹孔膜＝中胶层＋两侧初生壁，无次生壁、无质膜。' },
  { p:'p01', q:20, you:'BCD',  ans:'BC',   t:'extra',   k:'taxonomy',   w:'多 D：晚出同名与多余名／晚出异名是两个概念，不能混用。' },

  /* ---------- 细胞 01 ---------- */
  { p:'c01', q:2,  you:'BD',   ans:'D',    t:'extra',   k:'membrane-protein', w:'多 B：外周蛋白靠离子键、氢键等非共价作用，不是共价键。' },
  { p:'c01', q:8,  you:'ABDE', ans:'AE',   t:'extra',   k:'membrane-lipid',   w:'多 B、D：甘油三酯不进膜；侧向扩散不等于跨层翻转。' },
  { p:'c01', q:9,  you:'ACD',  ans:'CD',   t:'extra',   k:'method',           w:'多 A：不能感染只能说明受体不匹配，推不出"抑制"。' },
  { p:'c01', q:10, you:'CD',   ans:'ABC',  t:'concept', k:'cell-cycle',       w:'脉冲标记：最先到 M 期的是标记时处在 G₂ 尾部的细胞，不带标记。' },
  { p:'c01', q:11, you:'AB',   ans:'ABD',  t:'miss',    k:'cell-cycle',       w:'漏 D：两次上升峰的间隔就是一个细胞周期，约 27 h。' },
  { p:'c01', q:12, you:'BD',   ans:'ABD',  t:'miss',    k:'cell-cycle',       w:'漏 A：A 图 4C 峰堆积，是典型的 M 期阻滞。' },
  { p:'c01', q:15, you:'BC',   ans:'C',    t:'extra',   k:'microscopy',       w:'多 B：工作距离只影响操作与样品厚度，与分辨率无关。' },
  { p:'c01', q:17, you:'A',    ans:'B',    t:'concept', k:'ribosome',         w:'真核起始用 40S 小亚基，30S 是原核 70S 的小亚基。' },
  { p:'c01', q:19, you:'D',    ans:'CD',   t:'miss',    k:'microscopy',       w:'漏 C：电镜分辨率可达 0.1 nm，与"能看蛋白核酸"是一套。' },
  { p:'c01', q:21, you:'AC',   ans:'ABC',  t:'miss',    k:'membrane-lipid',   w:'漏 B：胆固醇一头极性羟基、一头疏水甾环，是两亲分子。' },
  { p:'c01', q:22, you:'AD',   ans:'ABD',  t:'miss',    k:'organelle',        w:'漏 B：GFP 融合表达是最常用的活细胞蛋白定位手段。' },
  { p:'c01', q:24, you:'A',    ans:'AB',   t:'miss',    k:'method',           w:'漏 B：P4 的子细胞都发育为生殖细胞，是标准的命运追踪结论。' },
  { p:'c01', q:25, you:'B',    ans:'D',    t:'concept', k:'method',           w:'病毒在离心上清里，多走"取沉淀"一步等于把病毒扔掉。' },

  /* ---------- 植物 02 ---------- */
  { p:'p02', q:1,  you:'BCDE', ans:'ADE',  t:'both',    k:'meristem',   w:'漏 A 多 B、C：花分生组织可由茎端直接形成；束中形成层属初生。' },
  { p:'p02', q:2,  you:'ABDE', ans:'ABD',  t:'extra',   k:'meristem',   w:'多 E：侧根发生来自中柱鞘，属初生生长，不算次生生长。' },
  { p:'p02', q:3,  you:'AC',   ans:'BC',   t:'both',    k:'vascular',   w:'漏 B 多 A：形成层不是维管束必备；穿孔板纵向阻力最小。' },
  { p:'p02', q:4,  you:'ABE',  ans:'A',    t:'extra',   k:'stem',       w:'多 B、E：单子叶没有年轮，也没有任何形成层。' },
  { p:'p02', q:5,  you:'CD',   ans:'C',    t:'extra',   k:'root',       w:'多 D：须根同样有发达的根毛。' },
  { p:'p02', q:8,  you:'FFFFF',ans:'AE',   t:'blank',   k:'root',       w:'五项全判"否"；A（皮层一般不含木栓质）、E（根冠最外端最老）应为是。' },
  { p:'p02', q:9,  you:'BD',   ans:'ABD',  t:'miss',    k:'leaf',       w:'漏 A：阴生叶大而薄，利于弱光下截获光能。' },
  { p:'p02', q:10, you:'ABDE', ans:'DE',   t:'extra',   k:'root',       w:'多 A、B：木本也有须根系；单子叶不定根同样产生侧根。' },
  { p:'p02', q:13, you:'ABCE', ans:'ACE',  t:'extra',   k:'vascular',   w:'多 B：导管与筛管的运输都是单向的，不存在"均具双向运输"。' },
  { p:'p02', q:15, you:'D',    ans:'B',    t:'concept', k:'meristem',   w:'居间分生组织是初生分生组织的残留，与初生分生组织最接近。' },
  { p:'p02', q:16, you:'CD',   ans:'D',    t:'extra',   k:'meristem',   w:'多 C：束中形成层是原形成层残留，属初生，不是次生分生组织。' },
  { p:'p02', q:17, you:'ACD',  ans:'BD',   t:'concept', k:'meristem',   w:'额外形成层＝次生（中柱鞘脱分化）＋侧生（与表面平行）。' },
  { p:'p02', q:18, you:'FFFF', ans:'D',    t:'blank',   k:'meristem',   w:'四组全判"否"；D 组（原形成层／维管形成层／木栓形成层）有原始细胞。' },
  { p:'p02', q:19, you:'C',    ans:'AD',   t:'concept', k:'meristem',   w:'垂周＝径向分裂＋横分裂，分裂面都垂直于器官表面。' },
  { p:'p02', q:22, you:'BCD',  ans:'BC',   t:'extra',   k:'wall-pit',   w:'多 D：半纤维素在高尔基体合成，质膜上合成的是纤维素。' },
  { p:'p02', q:25, you:'AC',   ans:'ABD',  t:'both',    k:'vascular',   w:'漏 B、D 多 C：筛胞无伴胞、无筛板，成熟时核解体。' },
  { p:'p02', q:26, you:'AD',   ans:'ABD',  t:'miss',    k:'meristem',   w:'漏 B：后生韧皮部同样来自原形成层，属初生结构。' },
  { p:'p02', q:27, you:'AE',   ans:'ABDE', t:'miss',    k:'leaf',       w:'漏 B、D：子叶与气生根见光都能形成叶绿体。' },
  { p:'p02', q:29, you:'D',    ans:'A',    t:'concept', k:'meristem',   w:'贯穿一生的分生组织是茎端（＋根端），不是初生分生组织。' },
  { p:'p02', q:30, you:'ABCD', ans:'BCD',  t:'extra',   k:'taxonomy',   w:'多 A：sp. nov. 是新种，新组合用 comb. nov.。' },
  { p:'p02', q:31, you:'FFFF', ans:'B',    t:'blank',   k:'taxonomy',   w:'四选项全判"否"；门＞科＞属＞种。' },
  { p:'p02', q:32, you:'FFFF', ans:'B',    t:'blank',   k:'vascular',   w:'四选项全判"否"；环→螺→梯→网→孔。' },
  { p:'p02', q:33, you:'C',    ans:'A',    t:'concept', k:'wall-pit',   w:'初生纹孔场＝初生壁薄区＋胞间连丝密集，不是"纹孔密集"。' },

  /* ---------- 植物 02 训练 ---------- */
  { p:'p02t', q:1,  you:'BC',  ans:'B',   t:'extra',   k:'meristem',   w:'多 C：束间形成层来自髓射线薄壁细胞，不是原形成层。' },
  { p:'p02t', q:4,  you:'AB',  ans:'B',   t:'extra',   k:'root',       w:'多 A：凯氏带在径向壁与横向壁，切向壁没有。' },
  { p:'p02t', q:6,  you:'AB',  ans:'B',   t:'extra',   k:'meristem',   w:'多 A：节间拔长靠居间分生组织，顶端分生组织只管新叶新节。' },
  { p:'p02t', q:10, you:'AD',  ans:'A',   t:'extra',   k:'vascular',   w:'多 D：孔纹输导效率最高、环纹最低，方向记反了。' },
  { p:'p02t', q:16, you:'BD',  ans:'ABD', t:'miss',    k:'wall-pit',   w:'漏 A：纤维素由质膜上的纤维素合酶复合体合成。' },
  { p:'p02t', q:17, you:'ABD', ans:'ABDE',t:'miss',    k:'meristem',   w:'漏 E：后生木质部也由原形成层分化。' },
  { p:'p02t', q:19, you:'空',  ans:'ABE', t:'blank',   k:'root',       w:'整题未判；根构造综合题不能跳。' },

  /* ---------- 细胞训练 ---------- */
  { p:'ct', q:2,  you:'CDE',  ans:'C',   t:'concept', k:'membrane-lipid', w:'甘油三酯没有极性头，是纯疏水储能脂，不属于两亲分子。' },
  { p:'ct', q:3,  you:'ABD',  ans:'ABDE',t:'miss',    k:'membrane-lipid', w:'漏 E：胆固醇翻转在秒级，所以内外小叶分布均匀。' },
  { p:'ct', q:5,  you:'BDE',  ans:'ABD', t:'both',    k:'cell-cycle',     w:'漏 A 多 E：上升段宽度＝S 期；G₁ 可由周期长减出来。' },
  { p:'ct', q:10, you:'CE',   ans:'C',   t:'extra',   k:'method',         w:'多 E：亚细胞分离＋Western 可以给蛋白粗定位。' },
  { p:'ct', q:11, you:'ABE',  ans:'ABCE',t:'miss',    k:'method',         w:'漏 C：滤液加抗生素后回接，是病毒柯赫法则的标准一步。' },
  { p:'ct', q:15, you:'BCE',  ans:'ABCE',t:'miss',    k:'membrane-lipid', w:'漏 A：古菌疏水链是异戊二烯单位连成的 C20/C40 链。' },
  { p:'ct', q:16, you:'ABD',  ans:'ABDE',t:'miss',    k:'membrane-protein', w:'漏 E：糖链只朝外，正是膜不对称性的直接证据。' },
  { p:'ct', q:17, you:'ABCE', ans:'D',   t:'concept', k:'membrane-protein', w:'反向问整题判反：膜对极性、带电分子是低通透的。' },

  /* ---------- 双科复盘 ---------- */
  { p:'mix2', q:'细胞 1',  you:'CD',  ans:'D',   t:'extra', k:'membrane-lipid', w:'多 C：糖脂的糖基就是极性头，脑苷脂、神经节苷脂都靠它插在膜外小叶。' },
  { p:'mix2', q:'细胞 6',  you:'AD',  ans:'ABD', t:'miss',  k:'membrane-protein', w:'漏 B：膜蛋白锚定还有共价脂肪酸链（豆蔻酰化／棕榈酰化）一条。' },
  { p:'mix2', q:'细胞 10', you:'AC',  ans:'ABC', t:'miss',  k:'membrane-lipid', w:'漏 B：降温至 Tm 以下，膜脂由液晶态转为凝胶态。' },
  { p:'mix2', q:'细胞 18', you:'AB',  ans:'ABC', t:'miss',  k:'ribosome',       w:'漏 C：真核 40S＝18S rRNA＋33 种蛋白。' },
  { p:'mix2', q:'植物 4',  you:'B',   ans:'A',   t:'concept', k:'stem',         w:'单子叶＝散生＋无形成层＋有限维管束，三件事绑在一起。' },
  { p:'mix2', q:'植物 11', you:'ACD', ans:'ABD', t:'both',  k:'vascular',       w:'漏 B 多 C：筛胞没有筛板，筛板是筛管分子的结构。' },
  { p:'mix2', q:'植物 12', you:'C',   ans:'A',   t:'concept', k:'wall-pit',     w:'半纤维素与果胶在高尔基体合成；质膜上合成的是纤维素。' },
  { p:'mix2', q:'植物 15', you:'BCD', ans:'ABD', t:'both',  k:'wall-pit',       w:'漏 A 多 C：纹孔处初生壁与中胶层仍在，合称纹孔膜。' },
  { p:'mix2', q:'植物 17', you:'AB',  ans:'ABC', t:'miss',  k:'taxonomy',       w:'漏 C：学名排斜体，命名人排正体。' },

  /* ---------- 错题不定项 ---------- */
  { p:'mix1', q:2,  you:'AB',  ans:'ABD', t:'miss',    k:'membrane-lipid', w:'漏 D：链越短、不饱和键越多，膜流动性越高——这是唯一直接回答"流动性"的项。' },
  { p:'mix1', q:8,  you:'BD',  ans:'B',   t:'extra',   k:'ribosome',       w:'多 D：16S 是原核 30S 的，真核 40S 含 18S。' },
  { p:'mix1', q:17, you:'BC',  ans:'ABC', t:'miss',    k:'vascular',       w:'漏 A：筛胞成熟时无细胞核，但仍是生活细胞。' },
  { p:'mix1', q:18, you:'A',   ans:'AD',  t:'miss',    k:'vascular',       w:'漏 D：孔纹是加厚程度最强的类型，顺序的末端就是"最强"。' },

  /* ---------- 植物 03 ---------- */
  { p:'p03', q:3,  you:'ABD',  ans:'ACD',  t:'both',    k:'leaf',     w:'漏 C 多 B：夹竹桃是气孔窝（窝内有毛），气孔下陷是针叶树特征。' },
  { p:'p03', q:5,  you:'FFFF', ans:'A',    t:'blank',   k:'root',     w:'四选项全判"否"；由外向内：皮层→内皮层→原生→后生木质部。' },
  { p:'p03', q:6,  you:'FFFF', ans:'A',    t:'blank',   k:'wall-pit', w:'四选项全判"否"；纤维乱＝初生壁（皮层），纤维齐＝次生壁。' },
  { p:'p03', q:7,  you:'BC',   ans:'BCD',  t:'miss',    k:'wall-pit', w:'漏 D：中柱外的厚壁纤维细胞同样有次生壁。' },
  { p:'p03', q:8,  you:'BC',   ans:'AD',   t:'dir',     k:'stem',     w:'应拉木在上侧：上侧形成层活动增强、年轮更宽，下侧窄。' },
  { p:'p03', q:9,  you:'AC',   ans:'B',    t:'extra',   k:'stem',     w:'多 A、C：G 层纤维素多、木质素少，出拉力不出抗压。' },
  { p:'p03', q:10, you:'FFFF', ans:'C',    t:'blank',   k:'stem',     w:'四选项全判"否"；应拉木的特征细胞是胶质木纤维。' },
  { p:'p03', q:11, you:'D',    ans:'C',    t:'dir',     k:'ovule',    w:'珠心在珠被内侧：Nc 珠心、Mgs 大孢子、Int 珠被。' },
  { p:'p03', q:12, you:'FFFF', ans:'D',    t:'blank',   k:'ovule',    w:'四选项全判"否"；贝母型助细胞 n，反足细胞 3n。' },
  { p:'p03', q:13, you:'FFFF', ans:'C',    t:'blank',   k:'ovule',    w:'四选项全判"否"；贝母型胚乳 5n，2n=16 时为 40。' },
  { p:'p03', q:17, you:'CDE',  ans:'ACE',  t:'both',    k:'flower',   w:'漏 A 多 D：合子首次分裂就不对称；胚乳增殖多为对称分裂。' },
  { p:'p03', q:19, you:'CD',   ans:'A',    t:'dir',     k:'leaf',     w:'泡状细胞在近轴面（上表皮），木质部朝上表皮。' },
  { p:'p03', q:21, you:'A',    ans:'B',    t:'concept', k:'flower',   w:'切片里只有雄蕊原基、后期出现退化心皮残余，是雄花。' },
  { p:'p03', q:22, you:'B',    ans:'A',    t:'concept', k:'flower',   w:'同一套图前后要一致：花原基→雄蕊原基→花药，不选雌蕊结构。' },
  { p:'p03', q:23, you:'D',    ans:'C',    t:'concept', k:'flower',   w:'看"同时存在"要选时间窗最宽的一段（f–j）。' },
  { p:'p03', q:24, you:'B',    ans:'BC',   t:'miss',    k:'ovule',    w:'漏 C：8 核时珠孔端与合点端各 4 核。' },
  { p:'p03', q:25, you:'AD',   ans:'B',    t:'concept', k:'wall-pit', w:'花粉管隔塞＝胼胝质（β-1,3-葡聚糖），不是果胶或蛋白质。' },
  { p:'p03', q:26, you:'BCD',  ans:'AD',   t:'concept', k:'flower',   w:'花程式：A2+4 是 6 枚雄蕊；G(2:1:1-∞) 括号表示心皮合生、1 室。' },
  { p:'p03', q:27, you:'AD',   ans:'ABC',  t:'both',    k:'flower',   w:'漏 B、C 多 D：不定胚绕过胚囊，其余三种都经胚囊。' },

  /* ---------- 植物 04 ---------- */
  { p:'p04', q:2,  you:'AB',   ans:'AC',   t:'both',    k:'seed',      w:'漏 C 多 B：水解酶来自糊粉层与盾片上皮，胚芽鞘只保护。' },
  { p:'p04', q:4,  you:'ACD',  ans:'AC',   t:'extra',   k:'stem',      w:'多 D：晚材仍有小导管，只是直径小、数量少。' },
  { p:'p04', q:5,  you:'ABCD', ans:'ACDE', t:'both',    k:'leaf',      w:'漏 E 多 B：绿色花萼可光合；反足细胞无叶绿体。' },
  { p:'p04', q:8,  you:'A',    ans:'B',    t:'concept', k:'ovule',     w:'月见草型中央细胞只有 1 个单倍体核，胚乳 2n，卵是 n=36。' },
  { p:'p04', q:9,  you:'ABD',  ans:'AB',   t:'extra',   k:'pollinate', w:'多 D：异型花柱是促进异交、防止自交的机制。' },
  { p:'p04', q:10, you:'BA',   ans:'BE',   t:'both',    k:'pollinate', w:'漏 E 多 A：风媒花粉小而多、干燥无黏鞘，芒草与豚草都是风媒。' },
  { p:'p04', q:12, you:'ABCD', ans:'ABC',  t:'extra',   k:'flower',    w:'多 D："相当于"不等于"属于"，胚珠不是花的基本器官层级。' },
  { p:'p04', q:14, you:'ABD',  ans:'ABDE', t:'miss',    k:'ovule',     w:'漏 E：苔藓配子体是单倍体，靠有丝分裂产生配子。' },
  { p:'p04', q:17, you:'ACE',  ans:'ABCE', t:'miss',    k:'flower',    w:'漏 B：雄蕊是叶性器官，即小孢子叶。' },
  { p:'p04', q:18, you:'AC',   ans:'ACDE', t:'miss',    k:'ovule',     w:'漏 D、E：胚＝卵＋精＝3n，胚乳＝中央细胞＋精＝4n。' },

  /* ---------- 植物 05 ---------- */
  { p:'p05', q:2,  you:'ABCD', ans:'AB',   t:'extra',   k:'diversity', w:'多 C、D：蓝细菌没有有性生殖；栅藻是绿藻，不是蓝细菌。' },
  { p:'p05', q:5,  you:'ABCD', ans:'ACD',  t:'extra',   k:'diversity', w:'多 B：孢子囊孢子形成时核行有丝分裂，减数分裂在接合孢子萌发时。' },
  { p:'p05', q:10, you:'ABC',  ans:'ACD',  t:'both',    k:'seed',      w:'漏 D 多 B：上胚轴在子叶与胚芽之间，不是子叶与胚根之间。' },
  { p:'p05', q:11, you:'D',    ans:'BD',   t:'miss',    k:'seed',      w:'漏 B：小麦是禾谷类，成熟种子保留胚乳。' },
  { p:'p05', q:12, you:'BCD',  ans:'BD',   t:'extra',   k:'seed',      w:'多 C：银杏外层肉质部分是外种皮，不是假种皮。' },
  { p:'p05', q:16, you:'B',    ans:'D',    t:'dir',     k:'seed',      w:'盾片包在胚的最外侧，胚芽鞘在盾片之内——1、2 顺序对调了。' },
  { p:'p05', q:19, you:'ABC',  ans:'AB',   t:'extra',   k:'root',      w:'多 C：根冠边缘细胞脱落后仍有活性，不等于程序性死亡。' },
  { p:'p05', q:20, you:'AD',   ans:'D',    t:'extra',   k:'root',      w:'多 A：根没有典型的束间形成层，那是茎的结构。' },
  { p:'p05', q:22, you:'不清', ans:'AB',   t:'blank',   k:'root',      w:'根尖三组原始细胞：ELRC（表皮＋侧根冠）、CEI（皮层＋内皮层）、SI（中柱）。' },
  { p:'p05', q:23, you:'ABC',  ans:'ABD',  t:'both',    k:'root',      w:'漏 D 多 C：QC 消融后由近端中柱细胞补位，不是远端根冠柱细胞。' },
  { p:'p05', q:27, you:'ABD',  ans:'AD',   t:'extra',   k:'root',      w:'多 B：腋芽原基属外起源，不来自维管形成层。' },

  /* ---------- 细胞 04 ---------- */
  { p:'c04', q:3,  you:'CEG',  ans:'ACEG', t:'miss',    k:'transport', w:'漏 A：果糖经顶端膜 GLUT5 顺浓度梯度进入，是易化扩散。' },
  { p:'c04', q:4,  you:'ABC',  ans:'C',    t:'concept', k:'membrane-lipid', w:'图 A 头基是胆碱，应为磷脂酰胆碱；磷脂酰乙醇胺的头基少三个甲基。' },
  { p:'c04', q:5,  you:'BCDE', ans:'CDE',  t:'extra',   k:'transport', w:'多 B：通道只提高速率，不改变热力学平衡点。' },
  { p:'c04', q:7,  you:'E',    ans:'ADE',  t:'miss',    k:'transport', w:'漏 A、D：通透性 CO₂＞甘油＞蔗糖＞Cl⁻，带电离子最难。' },
  { p:'c04', q:12, you:'ABD',  ans:'AD',   t:'extra',   k:'method',    w:'多 B：Ca²⁺ 的作用是触发膜修复，不是抑制转运。' },
  { p:'c04', q:13, you:'BDE',  ans:'DE',   t:'extra',   k:'organelle', w:'多 B：DNA 聚合酶在细胞质合成后经核定位信号进核，不走高尔基体。' },
  { p:'c04', q:15, you:'ABCD', ans:'ABD',  t:'extra',   k:'organelle', w:'多 C：GPI 锚连在蛋白 C 端、朝膜外，不在 N-糖链上。' },
  { p:'c04', q:16, you:'AD',   ans:'BC',   t:'concept', k:'organelle', w:'过氧化物酶体：PTS1-PEX5 导入折叠蛋白；过氧化氢酶有催化性与过氧化性双重活性。' },
  { p:'c04', q:17, you:'CDE',  ans:'无',   t:'concept', k:'transport', w:'五个选项全错的坏题：CAX 方向、MCU 在内膜、果胶去甲酯化、CDPK 自带感应域。' },

  /* ---------- 综合复练 ---------- */
  { p:'mix3', q:4,  you:'BC',  ans:'AC',  t:'both',   k:'ribosome', w:'漏 A 多 B：真核 18S/40S，细菌 16S/30S，S 值不能错位配对。' },
  { p:'mix3', q:10, you:'BCD', ans:'BD',  t:'extra',  k:'meristem', w:'多 C：保卫母细胞最后一次分裂是对称的，不对称发生在谱系前期。' },
  { p:'mix3', q:19, you:'CD',  ans:'D',   t:'extra',  k:'wall-pit', w:'多 C：胼胝质是 β-1,3-葡聚糖，不是 α-1,3。' }
];

window.ERR_TYPE = {
  miss:    { label: '漏选',    cls: 'miss' },
  extra:   { label: '多选',    cls: 'extra' },
  both:    { label: '漏+多',   cls: 'both2' },
  dir:     { label: '方向反',  cls: 'dir' },
  blank:   { label: '空白/全否', cls: 'blank' },
  concept: { label: '概念',    cls: 'concept' }
};
