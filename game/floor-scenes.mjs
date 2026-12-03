const legacyScenes = new Map([
  ['003a1', ['workshop', 'background-lab']],
  ['005a1', ['rooftop', 'background-rooftop']],
  ['005e1', ['roof-evening', 'background-rooftop-evening']],
  ['005n1', ['roof-night', 'background-rooftop-night']],
]);

const sceneSources = [
  ["研究所休息区", ["001a4", "001e4", "001n4"], ["未来装置研究所休息区", "未来道具研究所休息区"]],
  ["设备室", ["003a1"], ["研究所设备室", "实验室"]],
  ["研究所电脑区", ["004a1", "004e1", "004n1"], ["电脑区"]],
  ["天台", ["005a1", "005e1", "005n1"], ["研究所天台"]],
  ["显像管工房门口", ["006a1", "006e1", "006n1"], ["研究所楼下", "显像管工房外"]],
  ["显像管工房内", ["007a1", "007n1"]],
  ["广播会馆外观", ["008a1"], ["秋叶原广播会馆外观", "广播会馆"]],
  ["广播会馆沿街入口", ["009a2"], ["广播会馆入口", "扭蛋机前"]],
  ["广播会馆四楼通道", ["010a1"], ["手办店门口"]],
  ["发布会会场", ["015a1"]],
  ["树荫楼外广场", ["020a1_mob", "020e1_mob", "020n1_mob"]],
  ["会议楼大厅", ["022a1_mob"], ["会场大厅"]],
  ["有观众的会议室", ["023a1_mob"], ["演讲会场", "讲座会场"]],
  ["售货机与储物柜", ["024a1", "024e1", "024n1"], ["自动售货机前", "投币储物柜"]],
  ["台阶红伞广场", ["025a1_mob", "025e1_mob", "025n1_mob"], ["露天茶座广场"]],
  ["CLOVERFIELD大楼外连桥", ["026a1", "026e1"], ["大楼外连桥", "行人连桥"]],
  ["圆形舞台活动会场", ["027a1_mob"], ["会场", "活动会场", "雷网翔会场", "演出会场"]],
  ["柳林神社", ["028a1", "028e1"]],
  ["May Queen门口", ["029a1"], ["女仆咖啡厅门口"]],
  ["May Queen咖啡厅内", ["030a1"], ["女仆咖啡厅", "May Queen"]],
  ["拉面店门口", ["032a1", "032e1"]],
  ["纸箱储藏室", ["033a1"], ["店铺储藏室", "后台储藏室"]],
  ["高层住宅楼外", ["034a1"], ["菲莉丝公寓楼下"]],
  ["高层住宅客厅", ["035a1", "035e1", "035n1"]],
  ["高层住宅卧室", ["036a1", "036n1"], ["菲莉丝卧室"]],
  ["旧公寓楼外", ["037a1", "037n1"]],
  ["萌郁的公寓", ["038a1", "038n2"], ["萌郁公寓", "桐生萌郁的公寓"]],
  ["公寓外廊", ["040n1"], ["萌郁公寓门外"]],
  ["沿街低层住宅门口", ["041a1", "041n1"], ["真由理家门口", "住宅门口"]],
  ["日式住宅起居室", ["042a1"], ["和式起居室", "神社内室"]],
  ["JR秋叶原站前广场", ["043a1", "043e1", "043n1_mob"], ["秋叶原站前广场"]],
  ["秋叶原站售票通道黄招牌", ["044a1", "044e1_mob"], ["秋叶原站检票口", "车站售票通道"]],
  ["秋叶原多车道主街", ["048a1"], ["秋叶原中央通"]],
  ["秋叶原商场招牌主街", ["049a1_mob", "049e1_mob", "049n1_mob"]],
  ["高架桥下", ["050e1", "050n1"]],
  ["蓝栏杆人行桥", ["051a1", "051e1"]],
  ["商业街宽步道", ["052a1_mob"], ["万世桥步道"]],
  ["秋叶原窄商业街", ["054a1_mob", "054n1_mob"], ["二手电脑街", "零件商业街"]],
  ["楼间后巷", ["055a1", "055e1", "055n1"]],
  ["小公园", ["057a1", "057n1"]],
  ["红桌绿椅小餐室", ["058a1"]],
  ["狭长店铺通道", ["059a1"], ["电子零件市场"]],
  ["自助洗衣店门口", ["060a1"], ["洗衣店", "投币洗衣店"]],
  ["墓地", ["061a2", "061e1"]],
  ["电车站台", ["064a1_mob"]],
  ["跨河大桥步道", ["066a1"]],
  ["东京国际展示场前广场", ["067a1", "067n1_mob"], ["漫展会场外", "国际展示场", "同人展会场外"]],
  ["成田机场第一航站楼", ["068n1"], ["成田机场", "机场航站楼", "机场"]],
  ["通勤电车车厢", ["072a1_mob", "072n1_mob"], ["电车车厢"]],
  ["汽车内后排视角", ["076e1"], ["车内", "出租车内"]],
];

const bundledSceneSources = [
  ['漫展馆内', 'convention-hall', ['同人展馆内', '漫展摊位区', '漫展室内', '同人展室内']],
  ['泳池', 'swimming-pool', ['室内泳池', '游泳馆', '室内游泳池']],
  ['摄影棚', 'photo-studio', ['摄影工作室', '室内摄影棚']],
  ['乐队排练室', 'band-rehearsal-room', ['排练室', '乐队练习室']],
  ['编辑部办公室', 'editorial-office', ['编辑部', '杂志编辑部']],
  ['时间机器内部', 'time-machine-interior', ['时间机器舱内', '时间机器驾驶舱']],
];

const periods = { a: '白天', e: '夕阳', n: '夜晚' };
const sceneId = code => legacyScenes.get(code)?.[0] ?? 'bg' + code;

export const floorSceneGroups = [
  ...sceneSources.map(([name, codes, aliases = []]) => ({
    name,
    default: sceneId(codes[0]),
    variants: codes.length > 1
      ? Object.fromEntries(codes.map(code => [periods[code[3]], sceneId(code)]))
      : {},
    aliases,
  })),
  ...bundledSceneSources.map(([name, id, aliases = []]) => ({ name, default: id, variants: {}, aliases })),
];

export const floorSceneAssets = new Map(sceneSources.flatMap(([, codes]) =>
  codes.map(code => [sceneId(code), legacyScenes.get(code)?.[1] ?? 'scene-bg' + code])));

const bundledSceneUrls = new Map(bundledSceneSources.map(([, id]) =>
  [id, new URL('../assets/scenes/' + id + '.webp', import.meta.url).href]));

export function resolveFloorSceneImage(scene, resolveLocal) {
  return bundledSceneUrls.get(scene) ?? resolveLocal(floorSceneAssets.get(scene) ?? 'background-lab');
}
