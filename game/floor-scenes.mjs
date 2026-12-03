const legacyScenes = new Map([
  ['003a1', ['workshop', 'background-lab']],
  ['005a1', ['rooftop', 'background-rooftop']],
  ['005e1', ['roof-evening', 'background-rooftop-evening']],
  ['005n1', ['roof-night', 'background-rooftop-night']],
]);

const sceneSources = [
  ["研究所休息区", ["001a4", "001e4", "001n4"], ["未来装置研究所休息区"]],
  ["设备室", ["003a1"], ["研究所设备室", "实验室"]],
  ["研究所电脑区", ["004a1", "004e1", "004n1"], ["电脑区"]],
  ["天台", ["005a1", "005e1", "005n1"], ["研究所天台"]],
  ["显像管工房门口", ["006a1", "006e1", "006n1"], ["研究所楼下", "显像管工房外"]],
  ["显像管工房内", ["007a1", "007n1"]],
  ["发布会会场", ["015a1"]],
  ["会议楼大厅", ["022a1_mob"]],
  ["有观众的会议室", ["023a1_mob"]],
  ["圆形舞台活动会场", ["027a1_mob"], ["会场", "演出会场"]],
  ["柳林神社", ["028a1", "028e1"]],
  ["May Queen门口", ["029a1"], ["女仆咖啡厅门口"]],
  ["May Queen咖啡厅内", ["030a1"], ["女仆咖啡厅", "May Queen"]],
  ["拉面店门口", ["032a1", "032e1"]],
  ["高层住宅楼外", ["034a1"]],
  ["高层住宅客厅", ["035a1", "035e1", "035n1"]],
  ["旧公寓楼外", ["037a1", "037n1"]],
  ["萌郁的公寓", ["038a1", "038n2"], ["萌郁公寓", "桐生萌郁的公寓"]],
  ["公寓外廊", ["040n1"]],
  ["JR秋叶原站前广场", ["043a1", "043e1", "043n1_mob"], ["秋叶原站前广场"]],
  ["秋叶原商场招牌主街", ["049a1_mob", "049e1_mob", "049n1_mob"]],
  ["楼间后巷", ["055a1", "055e1", "055n1"]],
  ["小公园", ["057a1", "057n1"]],
  ["红桌绿椅小餐室", ["058a1"]],
  ["墓地", ["061a2", "061e1"]],
  ["电车站台", ["064a1_mob"]],
  ["跨河大桥步道", ["066a1"]],
  ["东京国际展示场前广场", ["067a1", "067n1_mob"], ["漫展会场外", "同人展会场外"]],
  ["成田机场第一航站楼", ["068n1"]],
  ["通勤电车车厢", ["072a1_mob", "072n1_mob"], ["电车车厢"]],
];

const periods = { a: '白天', e: '夕阳', n: '夜晚' };
const sceneId = code => legacyScenes.get(code)?.[0] ?? 'bg' + code;

export const floorSceneGroups = sceneSources.map(([name, codes, aliases = []]) => ({
  name,
  default: sceneId(codes[0]),
  variants: codes.length > 1
    ? Object.fromEntries(codes.map(code => [periods[code[3]], sceneId(code)]))
    : {},
  aliases,
}));

export const floorSceneAssets = new Map(sceneSources.flatMap(([, codes]) =>
  codes.map(code => [sceneId(code), legacyScenes.get(code)?.[1] ?? 'scene-bg' + code])));
