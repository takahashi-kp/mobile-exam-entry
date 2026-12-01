import { ageOnDate, evaluateGuidanceAge, formatJapaneseDate } from "./guidance.js?v=20260713-01";
import { bytesToHex, decodeFelicaExamPayload, encodeFelicaExamPayload, eventHashFor, extractFelicaExamPayload, mergeFelicaExamGroup, patientHashFor } from "./felica-payload.mjs?v=20261130-01";

const DB_NAME = "mobile-exam-entry";
const DEFAULT_CLOUD_URL = "https://mobile-exam-entry-b6w9-z574.onrender.com/api/exam-records";
const FELICA_HELPER_URL = "http://127.0.0.1:8765";
const STORE = "records";
const SETTINGS = "settings";
const SCHEDULE_GROUPS = "scheduleGroups";
const SCHEDULE_PATIENTS = "schedulePatients";
const SCHEDULE_GROUP_EDIT_FIELDS = ["name", "customerName", "scheduledDate"];
const SCHEDULE_GROUP_REPLACE_FIELDS = ["customerName", "scheduledDate", "archivedAt"];
const SCHEDULE_CSV_HEADERS = ["受診者コード", "氏名", "カナ氏名", "性別名称", "生年月日"];
const EXAM_GROUP_VALUES = "examGroupValues";
const PROGRESS_SUMMARIES = "progressSummaries";
const QUESTIONNAIRE_RESPONSES = "questionnaireResponses";
const RECEPTIONS = "receptions";
let felicaHelperReady = false;

const URINE_TESTS = [
  { name: "尿蛋白定性", options: ["－", "±", "＋", "＋＋", "＋＋＋"] },
  { name: "尿糖定性", options: ["－", "±", "＋", "＋＋", "＋＋＋"] },
  { name: "尿潜血", options: ["－", "±", "＋", "＋＋", "＋＋＋"] },
  { name: "尿ウロビリノーゲン定性", options: ["±", "＋", "＋＋", "＋＋＋"] },
  { name: "ケトン体（アセトン体）", options: ["－", "±", "＋", "＋＋", "＋＋＋"] }
];
const FINDING_OPTIONS = ["放置可", "要観察", "要受診"];
const FINDING_FIELDS = ["結膜貧血", "甲状腺腫大", "心雑音", "脈の異常", "呼吸音異常", "その他"];
const DISEASE_STATUS_OPTIONS = ["治療中（服薬あり）", "治療中（服薬なし）", "経過観察中", "手術", "治癒"];
const DISEASE_ITEMS = [
  "高血圧",
  "糖尿病",
  "高脂血症・脂質異常症",
  "脳出血",
  "脳梗塞",
  "他 脳神経疾患",
  "狭心症・心筋梗塞",
  "不整脈",
  "他 心臓病",
  "貧血",
  "甲状腺疾患",
  "乳腺疾患",
  "結核・胸膜炎",
  "気管支喘息",
  "他 呼吸器疾患",
  "胃・十二指腸潰瘍",
  "胃ポリープ",
  "大腸ポリープ",
  "他 胃腸疾患",
  "B型肝炎・C型肝炎",
  "脂肪肝",
  "胆嚢ポリープ",
  "他 肝・胆疾患",
  "膵臓疾患",
  "慢性腎臓病・腎不全",
  "痛風・高尿酸血症",
  "他 腎臓疾患",
  "前立腺肥大",
  "他 泌尿器科疾患",
  "婦人科疾患",
  "眼科疾患",
  "耳鼻科疾患",
  "骨粗鬆症",
  "整形外科疾患",
  "皮膚疾患",
  "その他"
];
const DISEASE_TEXT_ITEMS = new Set([
  "他 脳神経疾患",
  "他 心臓病",
  "甲状腺疾患",
  "乳腺疾患",
  "他 呼吸器疾患",
  "他 胃腸疾患",
  "他 肝・胆疾患",
  "膵臓疾患",
  "他 腎臓疾患",
  "他 泌尿器科疾患",
  "婦人科疾患",
  "眼科疾患",
  "耳鼻科疾患",
  "整形外科疾患",
  "皮膚疾患",
  "その他"
]);
const YES_NO_OPTIONS = ["はい", "いいえ"];
const QUESTIONNAIRE_SECTIONS = [
  {
    title: "問診票",
    groups: [
      {
        title: "病気について",
        note: "該当する状態を選択してください。病名欄がある項目は必要に応じて入力します。",
        items: DISEASE_ITEMS.map((label) => ({
          id: `問診_病気_${label}`,
          label,
          type: DISEASE_TEXT_ITEMS.has(label) ? "multiCheckText" : "multiCheck",
          options: DISEASE_STATUS_OPTIONS,
          textLabel: "病名"
        }))
      },
      {
        title: "お薬の使用について",
        note: "あてはまる項目を選択し、薬剤名などが分かる場合は入力します。",
        items: [
          { id: "問診_薬_血液サラサラ", label: "血をサラサラにする薬", type: "checkText", textLabel: "薬剤名" },
          { id: "問診_薬_胃腸薬", label: "胃腸薬", type: "checkText", textLabel: "薬剤名" },
          { id: "問診_薬_その他", label: "その他", type: "checkText", textLabel: "内容" }
        ]
      },
      {
        title: "自覚症状について",
        items: [
          ...["頭痛", "めまい", "耳鳴り", "不安", "不眠", "体がだるい", "手のしびれ", "足のしびれ", "むくみ", "胸痛", "咳", "動悸", "息切れ", "腹痛", "下痢", "頻尿", "腰痛・関節痛"].map((label) => ({ id: `問診_症状_${label}`, label, type: "checkbox" })),
          { id: "問診_症状_その他", label: "その他", type: "checkText", textLabel: "内容" }
        ]
      },
      {
        title: "運転に関わる症状について",
        items: [
          { id: "問診_運転_意識消失", label: "意識を失ったことがある", type: "checkbox" },
          { id: "問診_運転_一時麻痺", label: "身体の全部または一部が一時的に思い通りに動かせなくなったことがある", type: "checkbox" },
          { id: "問診_運転_日中眠気", label: "十分な睡眠時間をとっていても、日中活動中に眠り込んでしまったことがある", type: "checkbox" }
        ]
      },
      {
        title: "検査について",
        items: [
          ...["ペースメーカー、ICD（埋め込み型除細動器）を装着している", "動脈瘤、下肢に深部静脈血栓症がある", "インスリンポンプ、持続グルコース測定器を装着している", "V-Pシャント、CVポートを留置している", "体内金属（ボルト、人工関節、インプラント）が入っている", "人工透析をしている", "乳がんの手術をした"].map((label) => ({ id: `問診_検査_${label}`, label, type: "checkbox" }))
        ]
      },
      {
        title: "女性の方へ",
        items: [
          { id: "問診_女性_月経状況", label: "月経の状況", type: "select", options: ["月経中", "順調", "不順あり", "不正出血あり", "閉経した", "無月経"] },
          { id: "問診_女性_妊娠可能性", label: "妊娠の可能性", type: "selectText", options: ["可能性なし", "可能性あり", "妊娠中"], textLabel: "妊娠週数" }
        ]
      },
      {
        title: "個人情報の取扱いについて",
        note: "健康診断の目的等を理解した上で、実施主体が指定する者及び健診機関が保健事業、健診精度管理等の目的の範囲内で個人情報を使用することに同意します。",
        items: [
          { id: "問診_同意", label: "個人情報の取扱いに同意する", type: "checkbox", checkedValue: "同意する" }
        ]
      }
    ]
  },
  {
    title: "特定健康診査質問票",
    groups: [
      {
        title: "服薬・既往歴",
        items: [
          { id: "特定_01_血圧薬", label: "現在、血圧を下げる薬を使用していますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_02_血糖薬", label: "現在、血糖を下げる薬又はインスリン注射を使用していますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_03_脂質薬", label: "現在、コレステロールや中性脂肪を下げる薬を使用していますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_04_脳卒中", label: "医師から、脳卒中にかかっているといわれたり、治療を受けたことがありますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_05_心臓病", label: "医師から、心臓病にかかっているといわれたり、治療を受けたことがありますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_06_腎臓病", label: "医師から、慢性腎臓病や腎不全にかかっているといわれたり、治療を受けていますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_07_貧血", label: "医師から、貧血といわれたことがありますか。", type: "radio", options: YES_NO_OPTIONS }
        ]
      },
      {
        title: "喫煙・運動",
        items: [
          { id: "特定_08_喫煙", label: "現在、たばこを習慣的に吸っていますか。", type: "smokingAmount", options: ["はい", "以前は吸っていたが最近1か月間は吸っていない", "いいえ"] },
          { id: "特定_09_体重増加", label: "20歳の時の体重から10kg以上増加していますか。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_10_運動習慣", label: "1回30分以上の軽い汗をかく運動を週2日以上、1年以上実施している。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_11_身体活動", label: "日常生活で歩行又は同等の身体活動を1日1時間以上実施している。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_12_歩行速度", label: "ほぼ同じ年齢の同性と比較して歩く速度が速い。", type: "radio", options: YES_NO_OPTIONS }
        ]
      },
      {
        title: "食事・飲酒・睡眠",
        items: [
          { id: "特定_13_咀嚼", label: "食事をかんで食べる時の状態はどれにあてはまりますか。", type: "radio", options: ["何でもかんで食べることができる", "かみにくいことがある", "ほとんどかめない"] },
          { id: "特定_14_食速度", label: "人と比較して食べる速度が速い。", type: "radio", options: ["速い", "普通", "遅い"] },
          { id: "特定_15_就寝前夕食", label: "就寝前の2時間以内に夕食をとることが週に3回以上ある。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_16_間食", label: "朝昼夕の3食以外に間食や甘い飲み物を摂取していますか。", type: "radio", options: ["毎日", "時々", "ほとんど摂取しない"] },
          { id: "特定_17_朝食欠食", label: "朝食を抜くことが週に3回以上ある。", type: "radio", options: YES_NO_OPTIONS },
          { id: "特定_18_飲酒頻度", label: "お酒を飲む頻度はどのくらいですか。", type: "radio", options: ["毎日", "週5〜6日", "週3〜4日", "週1〜2日", "月に1〜3日", "月に1日未満", "やめた", "飲まない（飲めない）"] },
          { id: "特定_19_飲酒量", label: "飲酒日の1日当たりの飲酒量は。", type: "radio", options: ["1合未満", "1〜2合未満", "2〜3合未満", "3〜5合未満", "5合以上"] },
          { id: "特定_20_睡眠", label: "睡眠で休養が十分とれている。", type: "radio", options: YES_NO_OPTIONS }
        ]
      },
      {
        title: "生活習慣改善",
        items: [
          { id: "特定_21_生活改善", label: "運動や食生活等の生活習慣を改善してみようと思いますか。", type: "radio", options: ["改善するつもりはない", "改善するつもりである（概ね6ヶ月以内）", "近いうちに改善するつもりであり、少しずつ始めている", "既に改善に取り組んでいる（6ヶ月未満）", "既に改善に取り組んでいる（6ヶ月以上）"] },
          { id: "特定_22_保健指導", label: "生活習慣の改善について、これまでに特定保健指導を受けたことがありますか。", type: "radio", options: YES_NO_OPTIONS }
        ]
      }
    ]
  }
];
const PROGRESS_GROUPS = [
  { label: "便区分", target: "便区分", fields: ["便区分", "便区分_自由入力"] },
  { label: "視力", target: "視力", fields: ["視力右裸眼", "視力右矯正", "視力左裸眼", "視力左矯正", "視力_自由入力"] },
  { label: "X線", target: "X線", fields: ["胸部X線フィルム番号", "胃部X線フィルム番号", "塵肺", "アスベスト", "塵肺・アスベスト", "胸部X線_自由入力", "胃部X線_自由入力", "X線_自由入力"] },
  { label: "食後", target: "食後", fields: ["空腹時間（時）", "空腹時間（分）", "食後時間_自由入力"] },
  { label: "尿", target: "尿", fields: ["尿蛋白定性", "尿糖定性", "尿潜血", "尿ウロビリノーゲン定性", "ケトン体（アセトン体）", "尿PH", "尿検査_自由入力"] },
  { label: "血圧", target: "血圧", fields: ["1回目最高血圧", "1回目最低血圧", "2回目最高血圧", "2回目最低血圧", "血圧_自由入力"] },
  { label: "脈", target: "脈", fields: ["脈拍", "脈_自由入力"] },
  { label: "身体", target: "身体", fields: ["身長", "体重", "腹囲", "BMI", "身体計測_自由入力"] },
  { label: "聴力", target: "聴力", fields: ["聴力(右)1000Hz", "聴力(左)1000Hz", "聴力(右)4000Hz", "聴力(左)4000Hz", "聴力_自由入力"] },
  { label: "採血", target: "採血", fields: ["採血確認", "採血確認ログ", "採血管バーコード履歴"] },
  { label: "診察", target: "診察", fields: ["巡回診察", "結膜貧血", "甲状腺腫大", "心雑音", "脈の異常", "呼吸音異常", "その他", "その他_自由入力", "巡回診察_自由入力"] }
];
const EXAM_VALUE_RULES = {
  "視力": [
    { key: "視力右裸眼", label: "右 裸眼視力", min: 0, max: 2 },
    { key: "視力右矯正", label: "右 矯正視力", min: 0, max: 2 },
    { key: "視力左裸眼", label: "左 裸眼視力", min: 0, max: 2 },
    { key: "視力左矯正", label: "左 矯正視力", min: 0, max: 2 }
  ],
  "食後": [
    { key: "空腹時間（分）", label: "食後時間（分）", min: 0, max: 59, integer: true }
  ],
  "血圧": [
    { key: "1回目最高血圧", label: "1回目 最高血圧", min: 50, max: 300, integer: true },
    { key: "1回目最低血圧", label: "1回目 最低血圧", min: 30, max: 200, integer: true },
    { key: "2回目最高血圧", label: "2回目 最高血圧", min: 50, max: 300, integer: true },
    { key: "2回目最低血圧", label: "2回目 最低血圧", min: 30, max: 200, integer: true }
  ],
  "脈": [
    { key: "脈拍", label: "脈拍", min: 30, max: 220, integer: true }
  ],
  "身体": [
    { key: "身長", label: "身長", min: 80, max: 250, unit: "cm" },
    { key: "体重", label: "体重", min: 10, max: 300, unit: "kg" },
    { key: "腹囲", label: "腹囲", min: 30, max: 250, unit: "cm" }
  ]
};
const EXAM_HISTORY_KEY = "mobileExamRoute";
const MOBILE_EXAM_GROUPS = {
  "便区分": {
    label: "便区分", compact: true,
    fields: [
      { key: "便区分", label: "便区分", type: "select", options: ["1回", "2回"] },
      { key: "便区分_自由入力", label: "備考", maxlength: 15 }
    ]
  },
  "視力": {
    label: "視力",
    patientReview: true,
    fields: [
      { key: "視力右裸眼", label: "右 裸眼" },
      { key: "視力右矯正", label: "右 矯正" },
      { key: "視力左裸眼", label: "左 裸眼" },
      { key: "視力左矯正", label: "左 矯正" }
    ]
  },
  "血圧": {
    label: "血圧",
    patientReview: true,
    fields: [
      { key: "1回目最高血圧", label: "1回目 最高", unit: "mmHg" },
      { key: "1回目最低血圧", label: "1回目 最低", unit: "mmHg" },
      { key: "2回目最高血圧", label: "2回目 最高", unit: "mmHg" },
      { key: "2回目最低血圧", label: "2回目 最低", unit: "mmHg" }
    ]
  },
  "身体": {
    label: "身体計測",
    patientReview: true,
    fields: [
      { key: "身長", label: "身長", unit: "cm" },
      { key: "体重", label: "体重", unit: "kg" },
      { key: "腹囲", label: "腹囲", unit: "cm" }
    ]
  },
  "X線": {
    label: "X線", compact: true,
    fields: [
      { key: "胸部X線フィルム番号", label: "胸部X線フィルム番号", inputMode: "numeric", maxlength: 5 },
      { key: "塵肺", label: "塵肺", type: "select", options: ["該当"] },
      { key: "アスベスト", label: "アスベスト", type: "select", options: ["該当"] },
      { key: "胸部X線_自由入力", label: "胸部X線備考", maxlength: 15 },
      { key: "胃部X線フィルム番号", label: "胃部X線フィルム番号", inputMode: "numeric", maxlength: 5 },
      { key: "胃部X線_自由入力", label: "胃部X線備考", maxlength: 15 }
    ]
  },
  "食後": {
    label: "食後時間", compact: true,
    fields: [
      { key: "空腹時間（時）", label: "空腹時間（時）", placeholder: "数値または空腹" },
      { key: "空腹時間（分）", label: "空腹時間（分）", inputMode: "numeric", maxlength: 2 },
      { key: "食後時間_自由入力", label: "備考", maxlength: 15 }
    ]
  },
  "尿": {
    label: "尿検査", compact: true,
    fields: [
      ...URINE_TESTS.map(({ name, options }) => ({ key: name, label: name, type: "select", options })),
      { key: "尿PH", label: "尿PH", maxlength: 1 },
      { key: "尿検査_自由入力", label: "備考", maxlength: 15 }
    ]
  },
  "脈": {
    label: "脈", compact: true,
    fields: [
      { key: "脈拍", label: "脈拍", inputMode: "numeric", maxlength: 3 },
      { key: "脈_自由入力", label: "備考", maxlength: 15 }
    ]
  },
  "聴力": {
    label: "聴力", compact: true,
    fields: [
      { key: "聴力(右)1000Hz", label: "右 1000Hz", type: "select", options: ["所見なし", "所見あり"] },
      { key: "聴力(左)1000Hz", label: "左 1000Hz", type: "select", options: ["所見なし", "所見あり"] },
      { key: "聴力(右)4000Hz", label: "右 4000Hz", type: "select", options: ["所見なし", "所見あり"] },
      { key: "聴力(左)4000Hz", label: "左 4000Hz", type: "select", options: ["所見なし", "所見あり"] },
      { key: "聴力_自由入力", label: "備考", maxlength: 15 }
    ]
  },
  "保健指導": {
    label: "保健指導判定", compact: true,
    fields: [
      { key: "保健指導_保険", label: "保険", type: "select", options: ["はい", "いいえ"] },
      { key: "保健指導_HbA1c", label: "HbA1c有無", type: "select", options: ["あり", "なし"] },
      { key: "保健指導_内服", label: "内服", type: "select", options: ["なし", "あり"] }
    ]
  },
  "メモ": {
    label: "メモ", compact: true,
    fields: [{ key: "メモ", label: "メモ", type: "textarea", rows: 5 }]
  }
};

const form = document.querySelector("#examForm");
const questionnaireForm = document.querySelector("#questionnaireForm");
const questionnaireRoot = document.querySelector("#questionnaireRoot");
const urineGrid = document.querySelector("#urineGrid");
const findingGrid = document.querySelector("#findingGrid");
const statusEl = document.querySelector("#connectionStatus");
const recordRows = document.querySelector("#recordRows");
const scheduleRows = document.querySelector("#scheduleRows");
const searchRecords = document.querySelector("#searchRecords");
const syncMessage = document.querySelector("#syncMessage");
const appToast = document.querySelector("#appToast");
const mobileExamForm = document.querySelector("#mobileExamForm");
const mobilePatientLookup = document.querySelector("#mobilePatientLookup");
const mobileExamWorkspace = document.querySelector("#mobileExamWorkspace");
const mobilePatientCode = document.querySelector("#mobilePatientCode");
const mobileBmi = document.querySelector("#mobileBmi");
const entryBmi = document.querySelector("#entryBmi");
const cleanupSummary = document.querySelector("#cleanupSummary");
const guidanceFields = {
  year: document.querySelector("#guidanceYear"),
  sex: document.querySelector("#guidanceSex"),
  insurance: document.querySelector("#guidanceInsurance"),
  birthDate: document.querySelector("#guidanceBirthDate"),
  examDate: document.querySelector("#guidanceExamDate"),
  hba1c: document.querySelector("#guidanceHba1c"),
  mealTime: document.querySelector("#guidanceMealTime"),
  medication: document.querySelector("#guidanceMedication"),
  height: document.querySelector("#guidanceHeight"),
  weight: document.querySelector("#guidanceWeight"),
  waist: document.querySelector("#guidanceWaist")
};
const guidanceResult = document.querySelector("#guidanceResult");
const guidanceSummary = document.querySelector("#guidanceSummary");
const guidanceChecks = document.querySelector("#guidanceChecks");
const entryGuidanceBadge = document.querySelector("#entryGuidanceBadge");
const entryGuidanceResult = document.querySelector("#entryGuidanceResult");
const entryGuidanceSummary = document.querySelector("#entryGuidanceSummary");
const entryGuidanceChecks = document.querySelector("#entryGuidanceChecks");
const patientSummary = document.querySelector("#patientSummary");
const activeGroupLabel = document.querySelector("#activeGroupLabel");
const identityEditButton = document.querySelector("#editPatientIdentity");
const patientAgeDisplay = document.querySelector("#patientAgeDisplay");
const felicaStatus = document.querySelector("#felicaStatus");
const felicaReadCardButton = document.querySelector("#felicaReadCard");
const receptionPatientCode = document.querySelector("#receptionPatientCode");
const receptionState = document.querySelector("#receptionState");
const receptionActions = document.querySelector("#receptionActions");
const recoveryState = document.querySelector("#recoveryState");
const bloodTubeBarcode = document.querySelector("#bloodTubeBarcode");
const bloodBarcodeError = document.querySelector("#bloodBarcodeError");
const bloodConfirmationRows = document.querySelector("#bloodConfirmationRows");
const bloodConfirmationCount = document.querySelector("#bloodConfirmationCount");
let editingId = null;
let activeGroup = null;
let db;
let isDirty = false;
let isProgrammaticChange = false;
let personalValueBeforeEdit = "";
let patientIdentityEditable = false;
let syncInProgress = false;
let pullInProgress = false;
let lastAutomaticRefreshAt = 0;
let rosterExportInProgress = false;
let activeEntryGroup = "";
let activeMobileGroup = "視力";
const mobileDirtyGroups = new Set();
let mobilePatientChangeActive = false;
let entryGroupDirty = false;
let bloodScanQueue = Promise.resolve();
let nativeBarcodeTarget = "patient";
let personalChangeQueue = Promise.resolve();
let lastFelicaCard = null;
let felicaBusy = false;
let felicaPollBusy = false;
let boothCardPresent = false;
let boothCardPayload;
let boothIdentityBlocked = false;
let diagnosisCardSnapshot = null;

function renderDiagnosisCardResults() {
  const container = document.querySelector("#diagnosisCardResults");
  if (!container) return;
  const snapshot = diagnosisCardSnapshot;
  const code = String(form.elements.namedItem("個人番号")?.value || "").trim();
  const valid = !boothIdentityBlocked && snapshot?.binding.patientCode === code &&
    snapshot.binding.groupId === activeGroup?.id && snapshot.decoded.scheduledDate === activeGroup?.scheduledDate;
  const groups = valid ? snapshot.decoded.groupValues.filter(({ groupKey }) => groupKey !== "診察") : [];
  container.innerHTML = groups.length ? groups.map(({ groupKey, values }) => {
    const fields = Object.entries(values).filter(([, value]) => typeof value === "string" && value.trim());
    const label = PROGRESS_GROUPS.find(({ target }) => target === groupKey)?.label || groupKey;
    return fields.length ? `<section><h4>${escapeHtml(label)}</h4><dl>${fields.map(([key, value]) =>
      `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl></section>` : "";
  }).join("") || "カードに表示できる検査結果はありません。" :
    valid ? "カードに検査結果の記録がありません。" : "照合済みのカード結果はありません。";
}

function acceptFelicaSnapshot(result) {
  diagnosisCardSnapshot = result;
  renderDiagnosisCardResults();
  if (navigator.onLine) relayFelicaSnapshot(result).catch(() => {
    toast("カード結果をクラウドへ中継できませんでした。カードを読み直してください。", true);
  });
}

async function relayFelicaSnapshot({ binding, decoded }) {
  const groups = Object.fromEntries(decoded.groupValues.map(({ groupKey, values }) => [
    groupKey, Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === "string" && value.trim()))
  ]).filter(([, values]) => Object.keys(values).length));
  if (!Object.keys(groups).length) return;
  const settings = await getCloudSettings();
  if (!settings.url || !settings.key) return;
  const endpoint = new URL(settings.url, location.href);
  endpoint.pathname = endpoint.pathname.replace(/\/$/, "") + "/felica-relay";
  const response = await fetch(endpoint, {
    method: "POST", headers: cloudHeaders(settings),
    body: JSON.stringify({ groupId: binding.groupId, patientCode: binding.patientCode, scheduledDate: decoded.scheduledDate, groups })
  });
  if (!response.ok) throw new Error("FeliCa relay failed");
  const statuses = Object.values((await response.json()).groups || {});
  if (statuses.includes("conflict")) toast("カードとクラウドの検査結果に差があります。既存結果は上書きしていません。", true);
  if (statuses.includes("added")) await pullCloud({ silent: true });
}

let refreshTouch = null;
let refreshRunning = false;
const refreshIndicator = document.querySelector("#cloudRefreshIndicator");
function showCloudRefresh(state, distance = 0) {
  refreshIndicator.dataset.state = state;
  refreshIndicator.hidden = !state;
  refreshIndicator.style.setProperty("--pull-offset", `${Math.min(distance / 2, 40)}px`);
}
document.addEventListener("touchstart", (event) => {
  const scrolled = (event.composedPath()).some((node) => node.scrollTop > 0);
  refreshTouch = !refreshRunning && event.touches.length === 1 && !scrolled && window.scrollY <= 0
    && (window.visualViewport?.scale ?? 1) === 1
    ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
}, { passive: true });
document.addEventListener("touchmove", (event) => {
  if (!refreshTouch) return;
  const touch = event.touches[0];
  const dy = touch.clientY - refreshTouch.y;
  const dx = Math.abs(touch.clientX - refreshTouch.x);
  if (event.touches.length !== 1 || dy < -8 || dx > Math.max(16, dy) ||
      window.scrollY > 0 || event.composedPath().some((node) => node.scrollTop > 0)) {
    refreshTouch = null;
    showCloudRefresh("");
    return;
  }
  if (dy < 8) { showCloudRefresh(""); return; }
  if (event.cancelable) event.preventDefault();
  showCloudRefresh(dy >= 72 ? "ready" : "pull", dy);
}, { passive: false });
document.addEventListener("touchcancel", () => {
  refreshTouch = null;
  if (!refreshRunning) showCloudRefresh("");
});
document.addEventListener("touchstart", (event) => {
  if (event.touches.length > 1 && !refreshRunning) showCloudRefresh("");
}, { passive: true });
document.addEventListener("touchend", async (event) => {
  const start = refreshTouch;
  refreshTouch = null;
  const end = event.changedTouches[0];
  if (refreshRunning) return;
  if (!start || !end || event.touches.length || end.clientY - start.y < 72 ||
      Math.abs(end.clientX - start.x) > end.clientY - start.y || (window.visualViewport?.scale ?? 1) !== 1) {
    showCloudRefresh("");
    return;
  }
  if (event.cancelable) event.preventDefault();
  refreshRunning = true;
  showCloudRefresh("loading", 72);
  try {
    await refreshVisibleCloudData();
  } catch {
    toast("画面を更新できませんでした。", true);
  } finally {
    refreshRunning = false;
    showCloudRefresh("");
  }
}, { passive: false });

async function refreshVisibleCloudData() {
  const view = document.body.dataset.view;
  const group = activeGroup?.id;
  const code = String(form.elements.namedItem("個人番号")?.value || "").trim();
  const entryGroup = activeEntryGroup;
  const mobileGroup = activeMobileGroup;
  if (!await pullCloud()) return;
  if (!code || !["mobile", "entry"].includes(view) || view !== document.body.dataset.view ||
      entryGroup !== activeEntryGroup || mobileGroup !== activeMobileGroup ||
      group !== activeGroup?.id || code !== String(form.elements.namedItem("個人番号")?.value || "").trim() ||
      isDirty || entryGroupDirty || mobileDirtyGroups.size) return;
  await loadEntryForPersonalNumber(code);
  if (view === "mobile") {
    hydrateMobilePatientLine();
    hydrateMobileExamFields();
    await updateMobileExamStatus();
  }
}

function requireBoothIdentity() {
  if (!boothIdentityBlocked && !felicaBusy) return true;
  toast("受診者を確認できません。カードまたは受診票のバーコードを読み直してください。", true);
  return false;
}
let boothCardIdm = "";
let boothCardPatientCode = "";
let boothCardGroupId = "";
let receptionPatient = null;
let receptionWaitToken = 0;
const recoveryResults = [];
const recoveredCardVersions = new Set();
const questionnaireChoiceState = new WeakMap();

init();

async function init() {
  document.body.dataset.view = "entry";
  document.body.classList.toggle("smartphone-device", isSmartphoneDevice());
  db = await openDb();
  renderUrineControls();
  renderFindingControls();
  renderQuestionnaireControls();
  setupCollapsibleGroups();
  showEntryMenu();
  initializeExamHistory();
  bindUi();
  setupNativeBarcodeScanner();
  checkFelicaHelper();
  await loadSettings();
  await prepareSyncSchemaV2();
  await prepareReceptionSync();
  if (navigator.onLine) await syncAndRefresh({ force: true });
  await loadActiveGroup();
  await refreshScheduleRows();
  await refreshRows();
  updateEntryGuidanceSelection();
  updateOnlineStatus();
  window.addEventListener("online", () => {
    updateOnlineStatus();
    syncAndRefresh({ force: true }).catch(() => {});
  });
  window.addEventListener("offline", updateOnlineStatus);
  window.addEventListener("focus", () => syncAndRefresh().catch(() => {}));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncAndRefresh().catch(() => {});
  });
  window.setInterval(() => {
    if (document.body.dataset.view === "records" && !document.hidden) {
      syncAndRefresh().catch(() => {});
    }
  }, 120000);
  window.setInterval(() => pollFelicaForActiveBooth().catch(() => {}), 1200);
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function initializeExamHistory() {
  history.replaceState({ ...(history.state || {}), [EXAM_HISTORY_KEY]: "entry-menu" }, "", location.href);
  window.addEventListener("popstate", handleBrowserBackNavigation);
}

function pushExamHistory(route) {
  if (history.state?.[EXAM_HISTORY_KEY] === route) return;
  history.pushState({ ...(history.state || {}), [EXAM_HISTORY_KEY]: route }, "", location.href);
}

function replaceExamHistory(route) {
  history.replaceState({ ...(history.state || {}), [EXAM_HISTORY_KEY]: route }, "", location.href);
}

async function handleBrowserBackNavigation() {
  const view = document.body.dataset.view;
  if (view === "mobile") {
    await returnFromMobileExam({ fromHistory: true });
    return;
  }
  if (view === "entry" && activeEntryGroup) {
    await returnToEntryMenu({ fromHistory: true });
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 6);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE)) {
        const store = database.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
        store.createIndex("syncState", "syncState");
      }
      if (!database.objectStoreNames.contains(SETTINGS)) {
        database.createObjectStore(SETTINGS, { keyPath: "key" });
      }
      if (!database.objectStoreNames.contains(SCHEDULE_GROUPS)) {
        database.createObjectStore(SCHEDULE_GROUPS, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(SCHEDULE_PATIENTS)) {
        const patients = database.createObjectStore(SCHEDULE_PATIENTS, { keyPath: "id" });
        patients.createIndex("groupId", "groupId");
      }
      if (!database.objectStoreNames.contains(EXAM_GROUP_VALUES)) {
        const values = database.createObjectStore(EXAM_GROUP_VALUES, { keyPath: "id" });
        values.createIndex("recordId", "recordId");
        values.createIndex("patientKey", "patientKey");
      }
      if (!database.objectStoreNames.contains(PROGRESS_SUMMARIES)) {
        database.createObjectStore(PROGRESS_SUMMARIES, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(QUESTIONNAIRE_RESPONSES)) {
        const questionnaires = database.createObjectStore(QUESTIONNAIRE_RESPONSES, { keyPath: "id" });
        questionnaires.createIndex("patientKey", "patientKey");
        questionnaires.createIndex("syncState", "syncState");
      }
      if (!database.objectStoreNames.contains(RECEPTIONS)) {
        const receptions = database.createObjectStore(RECEPTIONS, { keyPath: "id" });
        receptions.createIndex("scheduleGroupId", "scheduleGroupId");
        receptions.createIndex("receivedAt", "receivedAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(storeName, mode = "readonly") {
  return db.transaction(storeName, mode).objectStore(storeName);
}

function put(storeName, value) {
  return new Promise((resolve, reject) => {
    const req = tx(storeName, "readwrite").put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAll(storeName) {
  return new Promise((resolve, reject) => {
    const req = tx(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getOne(storeName, key) {
  return new Promise((resolve, reject) => {
    const req = tx(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function deleteOne(storeName, key) {
  return new Promise((resolve, reject) => {
    const req = tx(storeName, "readwrite").delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function renderUrineControls() {
  URINE_TESTS.forEach(({ name, options }) => {
    urineGrid.appendChild(makeCheckGroup(name, options, "urine-row"));
  });
  const ph = document.createElement("label");
  ph.className = "short-input";
  ph.innerHTML = `<span>尿PH</span><input name="尿PH" maxlength="1" inputmode="decimal">`;
  urineGrid.appendChild(ph);
}

function renderFindingControls() {
  FINDING_FIELDS.forEach((field) => {
    const group = makeCheckGroup(field, FINDING_OPTIONS, "finding-row");
    if (field === "その他") {
      group.classList.add("other-finding");
      const input = document.createElement("input");
      input.name = "その他_自由入力";
      input.placeholder = "その他の内容";
      group.appendChild(input);
    }
    findingGrid.appendChild(group);
  });
}

function renderQuestionnaireControls() {
  if (!questionnaireRoot) return;
  questionnaireRoot.innerHTML = "";
  QUESTIONNAIRE_SECTIONS.forEach((section) => {
    const sectionEl = document.createElement("section");
    sectionEl.className = "questionnaire-section";
    sectionEl.innerHTML = `<h2>${escapeHtml(section.title)}</h2>`;
    section.groups.forEach((group) => {
      const groupEl = document.createElement("div");
      groupEl.className = "questionnaire-group section-block collapsible-group";
      groupEl.dataset.group = `問診_${group.title}`;
      groupEl.dataset.questionnaireGroupTitle = group.title;
      groupEl.innerHTML = `
        <h2>${escapeHtml(group.title)}</h2>
        ${group.note ? `<p class="questionnaire-note">${escapeHtml(group.note)}</p>` : ""}
      `;
      group.items.forEach((item) => groupEl.appendChild(renderQuestionnaireItem(item)));
      sectionEl.appendChild(groupEl);
    });
    questionnaireRoot.appendChild(sectionEl);
  });
}

function renderQuestionnaireItem(item) {
  const row = document.createElement("div");
  row.className = `question-row question-${item.type}`;
  const title = document.createElement("div");
  title.className = "question-title";
  title.textContent = item.label;
  row.appendChild(title);
  const controls = document.createElement("div");
  controls.className = "question-controls";
  if (item.type === "checkbox") {
    controls.appendChild(makeQuestionChoice(item.id, item.checkedValue || "該当", "checkbox"));
  } else if (item.type === "checkText") {
    controls.appendChild(makeQuestionChoice(item.id, item.checkedValue || "該当", "checkbox"));
    controls.appendChild(makeQuestionText(`${item.id}_text`, item.textLabel || "内容"));
  } else if (item.type === "text") {
    controls.appendChild(makeQuestionText(item.id, item.label));
  } else if (item.type === "select" || item.type === "selectText") {
    controls.appendChild(makeQuestionSelect(item.id, item.options || []));
    if (item.type === "selectText") controls.appendChild(makeQuestionText(`${item.id}_text`, item.textLabel || "内容"));
  } else if (item.type === "multiCheck" || item.type === "multiCheckText") {
    (item.options || []).forEach((option) => controls.appendChild(makeQuestionChoice(item.id, option, "checkbox")));
    if (item.type === "multiCheckText") controls.appendChild(makeQuestionText(`${item.id}_text`, item.textLabel || "内容"));
  } else if (item.type === "radio" || item.type === "radioText") {
    (item.options || []).forEach((option) => controls.appendChild(makeQuestionChoice(item.id, option, "radio")));
    if (item.type === "radioText") controls.appendChild(makeQuestionText(`${item.id}_text`, item.textLabel || "補足"));
  } else if (item.type === "smokingAmount") {
    const options = item.options || [];
    options.forEach((option) => controls.appendChild(makeQuestionChoice(item.id, option, "radio")));
    controls.appendChild(makeSmokingAmountControls(item.id, options[options.length - 1] || "いいえ"));
  }
  row.appendChild(controls);
  return row;
}

function makeQuestionChoice(name, value, type) {
  const label = document.createElement("label");
  label.className = "choice question-choice";
  label.innerHTML = `<input type="${type}" name="${escapeAttribute(name)}" value="${escapeAttribute(value)}">${escapeHtml(value)}`;
  return label;
}

function makeQuestionSelect(name, options) {
  const select = document.createElement("select");
  select.name = name;
  select.innerHTML = `<option value=""></option>${options.map((option) => `<option value="${escapeAttribute(option)}">${escapeHtml(option)}</option>`).join("")}`;
  return select;
}

function makeQuestionText(name, placeholder) {
  const input = document.createElement("input");
  input.name = name;
  input.placeholder = placeholder;
  return input;
}

function makeSmokingAmountControls(name, noValue) {
  const wrapper = document.createElement("div");
  wrapper.className = "smoking-amount";
  wrapper.hidden = true;
  wrapper.dataset.questionName = name;
  wrapper.dataset.noValue = noValue;
  wrapper.innerHTML = `
    <span>1日</span>
    <input class="smoking-count-input" name="${escapeAttribute(`${name}_cigarettesPerDay`)}" inputmode="numeric" pattern="[0-9]*" data-smoking-numeric aria-label="1日の本数">
    <span>本 ×</span>
    <input class="smoking-years-input" name="${escapeAttribute(`${name}_years`)}" inputmode="numeric" pattern="[0-9]*" data-smoking-numeric aria-label="年数">
    <span>年 =</span>
    <output class="smoking-total" aria-live="polite"></output>
  `;
  return wrapper;
}

function updateSmokingAmountFromEvent(event) {
  if (event.target?.matches?.("[data-smoking-numeric]")) {
    sanitizeSmokingNumericInput(event.target);
  }
  const row = event.target?.closest?.(".question-smokingAmount");
  if (row) updateSmokingAmountRow(row);
}

function sanitizeSmokingNumericInput(input) {
  const sanitized = String(input.value || "")
    .replace(/[０-９]/g, (char) => String(char.charCodeAt(0) - 0xFF10))
    .replace(/[^0-9]/g, "");
  if (input.value !== sanitized) input.value = sanitized;
}

function updateAllSmokingAmountRows() {
  questionnaireForm?.querySelectorAll(".question-smokingAmount").forEach(updateSmokingAmountRow);
}

function updateSmokingAmountRow(row) {
  const wrapper = row.querySelector(".smoking-amount");
  if (!wrapper) return;
  const name = wrapper.dataset.questionName || "";
  const selected = row.querySelector(`input[type="radio"][name="${cssEscape(name)}"]:checked`)?.value || "";
  const shouldShow = Boolean(selected) && selected !== wrapper.dataset.noValue;
  wrapper.hidden = !shouldShow;
  const countInput = wrapper.querySelector(".smoking-count-input");
  const yearsInput = wrapper.querySelector(".smoking-years-input");
  const total = wrapper.querySelector(".smoking-total");
  if (!shouldShow) {
    if (countInput) countInput.value = "";
    if (yearsInput) yearsInput.value = "";
    if (total) total.textContent = "";
    return;
  }
  const count = Number(countInput?.value || "");
  const years = Number(yearsInput?.value || "");
  total.textContent = Number.isFinite(count) && Number.isFinite(years) && countInput.value && yearsInput.value
    ? formatSmokingAmountProduct(count * years)
    : "";
}

function formatSmokingAmountProduct(value) {
  if (!Number.isFinite(value)) return "";
  return String(Math.round(value * 100) / 100).replace(/\.0+$/, "").replace(/(\.\d*[1-9])0+$/, "$1");
}

function makeCheckGroup(name, options, className) {
  const row = document.createElement("div");
  row.className = className;
  const title = document.createElement("span");
  title.className = "field-title";
  title.textContent = name;
  row.appendChild(title);
  options.forEach((option) => {
    const label = document.createElement("label");
    label.className = "choice";
    label.innerHTML = `<input type="checkbox" name="${escapeAttribute(name)}" value="${escapeAttribute(option)}" data-exclusive>${escapeHtml(option)}`;
    row.appendChild(label);
  });
  return row;
}

function bindUi() {
  document.querySelectorAll("button[data-view]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.view));
  });
  form.addEventListener("change", handleExclusiveCheckboxes);
  form.addEventListener("input", markDirtyFromEvent);
  form.addEventListener("input", updateEntryBmi);
  form.addEventListener("change", markDirtyFromEvent);
  questionnaireForm?.addEventListener("input", markDirtyFromEvent);
  questionnaireForm?.addEventListener("input", updateSmokingAmountFromEvent);
  questionnaireForm?.addEventListener("change", markDirtyFromEvent);
  questionnaireForm?.addEventListener("change", handleQuestionnaireDependencyChange);
  questionnaireForm?.addEventListener("pointerdown", rememberQuestionnaireChoiceState, true);
  questionnaireForm?.addEventListener("click", toggleQuestionnaireChoice, true);
  document.addEventListener("input", markDirtyFromEvent);
  document.addEventListener("change", markDirtyFromEvent);
  document.querySelector("#saveRecord").addEventListener("click", saveCurrentRecord);
  identityEditButton?.addEventListener("click", () => setPatientIdentityEditable(true));
  felicaReadCardButton?.addEventListener("click", readFelicaCardAndOpenPatient);
  window.addEventListener("android-felica-tag", handleAndroidFelicaTag);
  window.addEventListener("android-barcode-scanned", handleAndroidBarcodeScanned);
  window.addEventListener("android-barcode-error", handleAndroidBarcodeError);
  window.addEventListener("android-measurement-scanned", handleAndroidMeasurementScanned);
  window.addEventListener("android-measurement-error", handleAndroidMeasurementError);
  window.addEventListener("android-measurement-processing", handleAndroidMeasurementProcessing);
  window.addEventListener("android-back-request", handleAndroidBackRequest);
  document.querySelectorAll(".barcode-scan-button").forEach((button) => {
    button.addEventListener("click", startNativeBarcodeScan);
  });
  document.querySelectorAll(".measurement-scan-button").forEach((button) => {
    button.addEventListener("click", startNativeMeasurementScan);
  });
  document.querySelector("#lookupReceptionPatient")?.addEventListener("click", lookupReceptionPatient);
  receptionPatientCode?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    lookupReceptionPatient();
  });
  document.querySelector("#armReceptionCard")?.addEventListener("click", armReceptionCard);
  document.querySelector("#receiveWithoutCard")?.addEventListener("click", receiveReceptionWithoutCard);
  document.querySelector("#clearReception")?.addEventListener("click", resetReceptionWorkflow);
  document.querySelector("#scanRecoveryCard")?.addEventListener("click", recoverFromFelicaCard);
  document.querySelector("#saveQuestionnaire")?.addEventListener("click", saveQuestionnaireRecord);
  document.querySelector("#newRecord").addEventListener("click", async () => {
    if (await confirmSaveBeforeLeaving()) {
      startNewWalkInRecord();
    }
  });
  document.querySelector("#exportCsv").addEventListener("click", exportCsv);
  document.querySelector("#exportRosters")?.addEventListener("click", exportRosters);
  document.querySelectorAll("button[data-entry-group]").forEach((button) => {
    button.dataset.entryLabel = button.textContent.trim();
    button.addEventListener("click", () => openEntryGroup(button.dataset.entryGroup));
  });
  document.querySelector("#backToEntryMenu")?.addEventListener("click", returnToEntryMenu);
  document.querySelector("#registerEntryGroup")?.addEventListener("click", registerActiveEntryGroup);
  document.querySelector("#confirmEntryGroup")?.addEventListener("click", confirmActiveEntryGroup);
  document.querySelectorAll("[data-mobile-group]").forEach((button) => {
    button.addEventListener("click", () => selectMobileExamGroup(button.dataset.mobileGroup));
  });
  document.querySelector("#loadMobilePatient")?.addEventListener("click", loadMobilePatient);
  document.querySelector("#changeMobilePatient")?.addEventListener("click", changeMobilePatient);
  document.querySelector("#confirmMobileExam")?.addEventListener("click", confirmMobileExam);
  document.querySelector("#backFromMobileExam")?.addEventListener("click", returnFromMobileExam);
  mobilePatientCode?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    loadMobilePatient();
  });
  mobileExamForm?.addEventListener("input", handleMobileExamInput);
  bloodTubeBarcode?.addEventListener("keydown", handleBloodTubeBarcodeKeydown);
  document.querySelector("#refreshDiagnosisReference")?.addEventListener("click", renderDiagnosisReference);
  document.querySelector("#scheduleCsv").addEventListener("change", importScheduleCsv);
  document.querySelector("#downloadScheduleFormat")?.addEventListener("click", downloadScheduleFormat);
  document.querySelector("#pullSchedules")?.addEventListener("click", () => pullCloud({ schedulesOnly: true }));
  document.querySelector("#showArchivedSchedules")?.addEventListener("change", refreshScheduleRows);
  document.querySelector("#syncNow").addEventListener("click", syncPending);
  document.querySelector("#saveSettings").addEventListener("click", saveSettings);
  document.querySelector("#testSuccessFeedback")?.addEventListener("click", () => previewFeedback("success"));
  document.querySelector("#testErrorFeedback")?.addEventListener("click", () => previewFeedback("error"));
  document.querySelector("#pullCloud").addEventListener("click", pullCloud);
  document.querySelector("#deleteSyncedLocal").addEventListener("click", deleteSyncedLocalData);
  Object.values(guidanceFields).forEach((field) => field?.addEventListener("input", updateGuidanceSelection));
  Object.values(guidanceFields).forEach((field) => field?.addEventListener("change", updateGuidanceSelection));
  document.querySelector("#copyEntryToGuidance")?.addEventListener("click", copyEntryToGuidance);
  document.querySelector("#clearGuidance")?.addEventListener("click", clearGuidanceSelection);
  searchRecords.addEventListener("input", refreshRows);
  document.querySelector("#fastingHours").addEventListener("change", normalizeFastingHours);
  document.querySelectorAll('input[list="visionOptions"]').forEach((input) => {
    input.addEventListener("focus", () => {
      input.select();
      try {
        input.showPicker?.();
      } catch {
        // Some browsers open the datalist themselves and reject showPicker().
      }
    });
  });
  const personalInput = form.elements.namedItem("個人番号");
  const receptionInput = form.elements.namedItem("受付番号");
  personalInput.addEventListener("focus", () => {
    personalValueBeforeEdit = personalInput.value;
  });
  personalInput.addEventListener("change", queuePersonalNumberChange);
  personalInput.addEventListener("keydown", handlePersonalNumberKeydown);
  personalInput.addEventListener("input", handlePersonalNumberInput);
  receptionInput?.addEventListener("change", saveManualReceptionNumber);
  ["氏名", "カナ氏名", "性別名称", "生年月日"].forEach((name) => {
    form.elements.namedItem(name)?.addEventListener("input", updatePatientSummary);
  });
}

function setupNativeBarcodeScanner() {
  const available = Boolean(window.AndroidFelica?.request);
  document.body.classList.toggle("native-android-app", available);
  document.querySelectorAll(".barcode-scan-button").forEach((button) => {
    button.hidden = true;
  });
  document.querySelectorAll(".measurement-scan-button").forEach((button) => {
    button.hidden = true;
  });
  if (!available) return;
  try {
    const capabilities = JSON.parse(window.AndroidFelica.request("/capabilities", "{}") || "{}");
    document.body.classList.toggle("native-no-nfc", capabilities.ok && capabilities.nfc === false);
    document.querySelectorAll(".barcode-scan-button").forEach((button) => {
      button.hidden = !(capabilities.ok && capabilities.barcodeCamera === true);
    });
    document.querySelectorAll(".measurement-scan-button").forEach((button) => {
      button.hidden = !(capabilities.ok && capabilities.measurementCamera === true);
    });
  } catch {
    // Older Android builds do not contain the native barcode scanner.
  }
}

async function startNativeMeasurementScan() {
  try {
    await felicaRequest("/measurement/scan", { device: "AD-6351" });
  } catch (error) {
    toast(error.message || "測定器読取カメラを起動できませんでした。", true);
  }
}

function handleAndroidMeasurementError(event) {
  setMeasurementProcessing(false);
  const detail = String(event.detail?.text || "").trim();
  toast(detail || "身長と体重を認識できませんでした。もう一度撮影してください。", true);
}

async function handleAndroidMeasurementScanned(event) {
  setMeasurementProcessing(false);
  let height = normalizeMeasurementValue(event.detail?.height, 88, 210);
  let weight = normalizeMeasurementValue(event.detail?.weight, 2, 150.8);
  const candidates = Array.isArray(event.detail?.candidates)
    ? event.detail.candidates.filter(Boolean).slice(0, 4)
    : [];
  const candidateMessage = candidates.length
    ? `\nOCR候補: ${candidates.join("、")}`
    : "";

  const corrected = window.prompt(
    `${event.detail?.requiresReview ? "認識結果が一致しませんでした。" : "認識結果を確認してください。"}${candidateMessage}\n表示器を見て確認・修正し［OK］を押してください。\n身長(cm),体重(kg)`,
    `${height},${weight}`
  );
  if (corrected === null) return;
  const [correctedHeight, correctedWeight, ...extra] = corrected.split(/[,，]/).map((value) => value.trim());
  if (extra.length || !correctedHeight || !correctedWeight) {
    toast("身長と体重を『170.0,66.5』の形式で入力してください。", true);
    return;
  }
  height = normalizeMeasurementValue(correctedHeight, 88, 210);
  weight = normalizeMeasurementValue(correctedWeight, 2, 150.8);
  if (!height || !weight) {
    toast("身長または体重が入力範囲外です。", true);
    return;
  }
  const bmi = calculateBmi(height, weight);

  if (document.body.dataset.view === "mobile") {
    if (activeMobileGroup !== "身体") await selectMobileExamGroup("身体");
    const heightInput = mobileExamForm?.querySelector('[data-mobile-field="身長"]');
    const weightInput = mobileExamForm?.querySelector('[data-mobile-field="体重"]');
    if (!confirmMeasurementOverwrite(heightInput?.value, weightInput?.value)) return;
    heightInput.value = height;
    weightInput.value = weight;
    heightInput.dispatchEvent(new Event("input", { bubbles: true }));
    weightInput.dispatchEvent(new Event("input", { bubbles: true }));
    toast(`身長 ${height}cm、体重 ${weight}kg、BMI ${bmi}を読み取りました。`);
    return;
  }

  if (document.body.dataset.view === "entry") {
    if (activeEntryGroup !== "身体") await openEntryGroup("身体");
    const heightInput = form.elements.namedItem("身長");
    const weightInput = form.elements.namedItem("体重");
    if (!confirmMeasurementOverwrite(heightInput?.value, weightInput?.value)) return;
    heightInput.value = height;
    weightInput.value = weight;
    heightInput.dispatchEvent(new Event("input", { bubbles: true }));
    weightInput.dispatchEvent(new Event("input", { bubbles: true }));
    updateEntryBmi();
    toast(`身長 ${height}cm、体重 ${weight}kg、BMI ${bmi}を読み取りました。`);
  }
}

function handleAndroidMeasurementProcessing(event) {
  setMeasurementProcessing(Boolean(event.detail?.active));
}

function setMeasurementProcessing(active) {
  if (!appToast) return;
  const wasProcessing = appToast.classList.contains("processing");
  window.clearTimeout(toast.hideTimer);
  appToast.classList.toggle("processing", active);
  if (active) {
    appToast.textContent = "計算中…";
    appToast.classList.remove("error");
    appToast.classList.add("visible");
    return;
  }
  if (!wasProcessing) return;
  appToast.classList.remove("processing", "visible");
  document.body.classList.remove("toast-visible");
  document.body.style.removeProperty("--toast-reserved-space");
}

function normalizeMeasurementValue(value, minimum, maximum) {
  const number = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number.toFixed(1) : "";
}

function confirmMeasurementOverwrite(currentHeight, currentWeight) {
  if (!String(currentHeight || "").trim() && !String(currentWeight || "").trim()) return true;
  return window.confirm("既存の身長・体重を上書きします。よろしいですか？");
}

function calculateBmi(heightValue, weightValue) {
  const height = Number(heightValue);
  const weight = Number(weightValue);
  const bmi = height > 0 && weight > 0 ? weight / ((height / 100) ** 2) : NaN;
  return Number.isFinite(bmi) ? bmi.toFixed(1) : "--";
}

function updateEntryBmi() {
  if (!entryBmi) return;
  const value = calculateBmi(
    form.elements.namedItem("身長")?.value,
    form.elements.namedItem("体重")?.value
  );
  entryBmi.textContent = value;
  const bmiField = form.elements.namedItem("BMI");
  if (bmiField) bmiField.value = value === "--" ? "" : value;
}

async function startNativeBarcodeScan(event) {
  nativeBarcodeTarget = event?.currentTarget?.dataset.barcodeTarget || "patient";
  try {
    await felicaRequest("/barcode/scan", {});
  } catch (error) {
    nativeBarcodeTarget = "patient";
    toast(error.message || "カメラを起動できませんでした。", true);
  }
}

async function handleAndroidBarcodeError(event) {
  nativeBarcodeTarget = "patient";
  const detail = String(event.detail?.text || "").trim();
  await playFelicaFeedback("error");
  toast(detail || "カメラを起動できませんでした。ほかのカメラアプリを閉じて、もう一度お試しください。", true);
}

async function handleAndroidBarcodeScanned(event) {
  const code = String(event.detail?.text || "").trim();
  if (!code) {
    await playFelicaFeedback("error");
    toast("バーコードを読み取れませんでした。", true);
    return;
  }
  const target = nativeBarcodeTarget;
  nativeBarcodeTarget = "patient";
  if (target === "blood-tube" && document.body.dataset.view === "entry" && activeEntryGroup === "採血") {
    if (bloodTubeBarcode) bloodTubeBarcode.value = code;
    await queueBloodTubeBarcode(code);
    return;
  }
  await playFelicaFeedback("success");
  const view = document.body.dataset.view;
  if (view === "reception") {
    receptionPatientCode.value = code;
    await lookupReceptionPatient();
    return;
  }
  if (view === "mobile") {
    mobilePatientCode.value = code;
    if (await loadMobilePatient() && (await getPlannedPatient(code) || await findRecordByPatient(code))) boothIdentityBlocked = false;
    return;
  }
  if (view === "entry") {
    await loadEntryPatientFromBarcode(code);
    if (String(form.elements.namedItem("個人番号")?.value || "").trim() === code &&
        (await getPlannedPatient(code) || await findRecordByPatient(code))) boothIdentityBlocked = false;
    toast(`個人番号 ${code} を読み取りました`);
  }
}

async function loadEntryPatientFromBarcode(code) {
  const personalInput = form.elements.namedItem("個人番号");
  const currentCode = String(personalValueBeforeEdit || personalInput?.value || "").trim();
  if (currentCode && currentCode !== code && (isDirty || entryGroupDirty) && hasCurrentInput()) {
    personalInput.value = code;
    await handlePersonalNumberChange({ target: personalInput, stopPropagation() {} });
  } else {
    await loadEntryForPersonalNumber(code);
  }
  await updatePatientSummary();
  if (activeEntryGroup) await updateEntryVerificationUi();
  if (activeEntryGroup === "採血") scheduleBloodPatientRefresh();
}

function handleAndroidFelicaTag() {
  if (document.hidden || felicaBusy) return;
  const view = document.body.dataset.view;
  if (view === "entry") {
    window.setTimeout(() => readFelicaCardAndOpenPatient(), 80);
  } else if (view === "mobile") {
    window.setTimeout(() => readFelicaCardAndLoadMobilePatient(), 80);
  } else if (view === "reception") {
    window.setTimeout(() => handleReceptionFelicaTag(), 80);
  }
}

function handleAndroidBackRequest(event) {
  const view = document.body.dataset.view;
  if (view === "mobile") {
    event.preventDefault();
    returnFromMobileExam();
    return;
  }
  if (view === "entry" && activeEntryGroup) {
    event.preventDefault();
    returnToEntryMenu();
  }
}

function numericExamValue(value) {
  const normalized = String(value ?? "").trim().replace("，", ".").replace(",", ".");
  if (!normalized) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

function validateExamValues(values, groupKey = "") {
  const groups = groupKey ? [groupKey] : Object.keys(EXAM_VALUE_RULES);
  for (const group of groups) {
    for (const rule of EXAM_VALUE_RULES[group] || []) {
      const raw = String(values?.[rule.key] ?? "").trim();
      if (!raw) continue;
      const number = numericExamValue(raw);
      if (!Number.isFinite(number)) {
        return { field: rule.key, message: `${rule.label}は数値で入力してください。` };
      }
      if (rule.integer && !Number.isInteger(number)) {
        return { field: rule.key, message: `${rule.label}は整数で入力してください。` };
      }
      if (number < rule.min || number > rule.max) {
        const unit = rule.unit || "";
        return {
          field: rule.key,
          message: `${rule.label}が入力可能な範囲（${rule.min}～${rule.max}${unit}）を外れています。測定値を確認してください。`
        };
      }
    }
  }

  if (!groupKey || groupKey === "血圧") {
    for (const count of ["1回目", "2回目"]) {
      const systolicKey = `${count}最高血圧`;
      const diastolicKey = `${count}最低血圧`;
      const systolic = numericExamValue(values?.[systolicKey]);
      const diastolic = numericExamValue(values?.[diastolicKey]);
      if (Number.isFinite(systolic) && Number.isFinite(diastolic) && systolic <= diastolic) {
        return {
          field: systolicKey,
          message: `${count}の最高血圧が最低血圧以下になっています。入力値を確認してください。`
        };
      }
    }
  }
  return null;
}

function showExamValueError(error, mobile = false) {
  if (!error) return false;
  window.alert(`入力値を確認してください。\n\n${error.message}`);
  const selector = mobile
    ? `[data-mobile-field="${cssEscape(error.field)}"]`
    : `[name="${cssEscape(error.field)}"]`;
  const input = (mobile ? mobileExamForm : form)?.querySelector(selector);
  if (input) {
    input.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => input.focus(), 250);
  }
  return true;
}

async function felicaRequest(path, body) {
  if (window.AndroidFelica?.request) {
    let result;
    try {
      result = JSON.parse(window.AndroidFelica.request(path, body === undefined ? "" : JSON.stringify(body)) || "{}");
    } catch (cause) {
      const error = new Error("Android NFCとの通信結果を読み取れませんでした。");
      error.cause = cause;
      throw error;
    }
    if (!result.ok) {
      const error = new Error(result.error || "Android NFCとの通信に失敗しました。");
      error.result = result;
      throw error;
    }
    return result;
  }
  const response = await fetch(`${FELICA_HELPER_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store"
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    const error = new Error(result.error || `FeliCa補助アプリとの通信に失敗しました（${response.status}）`);
    error.status = response.status;
    error.result = result;
    throw error;
  }
  return result;
}

async function playFelicaFeedback(outcome) {
  if (!window.AndroidFelica?.request) return;
  try {
    await felicaRequest("/feedback/play", { outcome });
  } catch {
    // Screen feedback remains available when audio or vibration cannot be played.
  }
}

function setFelicaStatus(message, state = "") {
  if (!felicaStatus) return;
  felicaStatus.textContent = message;
  felicaStatus.classList.toggle("is-ready", state === "ready");
  felicaStatus.classList.toggle("is-error", state === "error");
}

async function checkFelicaHelper() {
  try {
    await felicaRequest("/health");
    felicaHelperReady = true;
    setFelicaStatus("FeliCa接続可", "ready");
  } catch {
    felicaHelperReady = false;
    setFelicaStatus("FeliCa補助アプリ未起動", "error");
  }
}

async function readFelicaCard() {
  const card = await felicaRequest("/card/read", {});
  lastFelicaCard = card;
  setFelicaStatus(`カード ${card.idm.slice(-4)} 読取済`, "ready");
  return card;
}

async function lookupFelicaBinding(card, { reception = false } = {}) {
  const result = await felicaRequest("/binding/lookup", { idm: card.idm });
  const storedBinding = result.binding || null;
  if (!activeGroup) return { ...result, binding: null, storedBinding };
  try {
    const payload = await readFelicaPayload(card);
    const decoded = decodeFelicaExamPayload(payload);
    const activeGroupId = String(activeGroup.id);
    if (decoded.version === 1 || !decoded.scheduledDate || !activeGroup.scheduledDate) {
      return { ...result, binding: null, storedBinding, decoded,
        cardLookupError: "健診の予定日を照合できません。予定管理と受付登録を確認してください。" };
    }
    const cardEventMatches = decoded.eventHash === eventHashFor(activeGroupId);
    const cardDateMatches = Boolean(decoded.scheduledDate) && decoded.scheduledDate === activeGroup.scheduledDate;
    if (!cardEventMatches || !cardDateMatches) {
      return {
        ...result,
        binding: null,
        storedBinding,
        decoded,
        cardLookupError: `別の健診で使用したカードです${decoded.scheduledDate ? `（カード予定日: ${decoded.scheduledDate}）` : ""}。受付で今回の受診者へ再登録してください。`
      };
    }
    const bindingMatchesCard = storedBinding
      && String(storedBinding.groupId) === activeGroupId
      && patientHashFor(storedBinding.groupId, storedBinding.patientCode) === decoded.patientHash;

    const patients = (await getAll(SCHEDULE_PATIENTS)).filter((patient) => String(patient.groupId) === activeGroupId);
    const matches = patients.filter((patient) => patientHashFor(activeGroup.id, patient["受診者コード"] || "") === decoded.patientHash);
    if (!matches.length) {
      return {
        ...result,
        binding: null,
        storedBinding,
        decoded,
        cardLookupError: "カード本体の受診者情報と端末内の登録が一致しません。受付でカードを再登録してください。"
      };
    }
    if (matches.length > 1) {
      return { ...result, binding: null, storedBinding, decoded, cardLookupError: "カードの照合値が複数の受診者と一致しました。" };
    }
    const binding = {
      idm: card.idm,
      patientCode: String(matches[0]["受診者コード"] || ""),
      groupId: activeGroupId
    };
    if (!reception && !bindingMatchesCard) await felicaRequest("/binding/save", { ...binding, overwrite: true });
    return { ...result, binding, storedBinding, decoded, rebuiltFromCard: true };
  } catch (error) {
    return {
      ...result,
      binding: null,
      storedBinding,
      cardLookupError: error.message || "カード内の受付情報を確認できませんでした。"
    };
  }
}

async function readFelicaPayload(card) {
  if (card.cardData?.payloadHex) {
    const payloadHex = String(card.cardData.payloadHex || "");
    return Uint8Array.from(payloadHex.match(/.{2}/g) || [], (pair) => Number.parseInt(pair, 16));
  }
  const backup = await felicaRequest("/card/backup", {});
  if (String(backup.idm || "").toUpperCase() !== String(card.idm || "").toUpperCase()) {
    throw new Error("読取中に別のカードへ置き換わりました。");
  }
  return extractFelicaExamPayload(backup.blocks).payload;
}

async function readFelicaCardAndOpenPatient() {
  if (felicaBusy) return;
  felicaBusy = true;
  boothIdentityBlocked = true;
  diagnosisCardSnapshot = null;
  renderDiagnosisCardResults();
  felicaReadCardButton.disabled = true;
  try {
    const card = await readFelicaCard();
    const result = await lookupFelicaBinding(card);
    if (!result.binding) {
      await playFelicaFeedback("warning");
      toast(result.cardLookupError || "未登録のカードです。受付画面で受診者を登録してください。", true);
      return;
    }
    const currentGroupId = String(activeGroup?.id || "");
    if (currentGroupId && String(result.binding.groupId) !== currentGroupId) {
      await playFelicaFeedback("error");
      toast("このカードは現在とは別の予定グループに登録されています。", true);
      return;
    }
    const patientCode = String(result.binding.patientCode || "");
    const currentCode = String(form.elements.namedItem("個人番号")?.value || "").trim();
    if (activeEntryGroup && entryGroupDirty && currentCode !== patientCode) {
      await playFelicaFeedback("warning");
      toast("前の受診者に未登録の入力があります。登録または取消後にカードを読み直してください。", true);
      return;
    }
    boothCardPresent = true;
    boothCardIdm = card.idm;
    boothCardPatientCode = patientCode;
    boothCardGroupId = String(result.binding.groupId || "");
    await loadEntryForPersonalNumber(patientCode);
    boothIdentityBlocked = false;
    acceptFelicaSnapshot(result);
    if (document.body.dataset.view !== "entry") await switchView("entry");
    await updateEntryVerificationUi();
    if (activeEntryGroup === "採血") requestAnimationFrame(() => bloodTubeBarcode?.focus());
    await playFelicaFeedback("success");
    toast("FeliCaで受診者を確認しました");
  } catch (error) {
    await playFelicaFeedback("error");
    setFelicaStatus("カード読取エラー", "error");
    toast(`カードを読み取れません。カードを置き直してください。${error.message ? ` (${error.message})` : ""}`, true);
  } finally {
    felicaReadCardButton.disabled = false;
    felicaBusy = false;
  }
}

async function readFelicaCardAndLoadMobilePatient() {
  if (felicaBusy) return;
  felicaBusy = true;
  boothIdentityBlocked = true;
  diagnosisCardSnapshot = null;
  renderDiagnosisCardResults();
  try {
    const card = await readFelicaCard();
    const result = await lookupFelicaBinding(card);
    const binding = result.binding;
    if (!binding) {
      await playFelicaFeedback("warning");
      toast(result.cardLookupError || "未登録のカードです。受付画面で受診者を登録してください。", true);
      return;
    }
    if (String(binding.groupId) !== String(activeGroup?.id || "")) {
      await playFelicaFeedback("error");
      toast("現在とは別の予定グループに登録されたカードです。", true);
      return;
    }
    boothCardPresent = true;
    boothCardIdm = card.idm;
    boothCardPatientCode = String(binding.patientCode || "");
    boothCardGroupId = String(binding.groupId || "");
    if (mobilePatientCode) mobilePatientCode.value = boothCardPatientCode;
    if (!await loadMobilePatient()) return;
    boothIdentityBlocked = false;
    acceptFelicaSnapshot(result);
    setFelicaStatus(`カード ${card.idm.slice(-4)} 受診者表示中`, "ready");
    await playFelicaFeedback("success");
    toast(`個人番号 ${boothCardPatientCode} を表示しました`);
  } catch (error) {
    await playFelicaFeedback("error");
    setFelicaStatus("カード読取エラー", "error");
    toast(`カードを読み取れません。カードを当て直してください。${error.message ? ` (${error.message})` : ""}`, true);
  } finally {
    felicaBusy = false;
  }
}

function activeBoothCanWriteFelica() {
  const patientCode = String(form.elements.namedItem("個人番号")?.value || "").trim();
  return boothCardPresent
    && Boolean(boothCardIdm)
    && boothCardPatientCode === patientCode
    && boothCardGroupId === String(activeGroup?.id || "");
}

async function pollFelicaForActiveBooth() {
  if (document.body.dataset.view !== "entry" || !activeEntryGroup || felicaBusy || felicaPollBusy || document.hidden) return;
  const group = activeGroup;
  const entryGroup = activeEntryGroup;
  felicaPollBusy = true;
  try {
    await felicaRequest("/health");
    felicaHelperReady = true;
    const card = await felicaRequest("/card/read", {});
    if (document.body.dataset.view !== "entry" || activeGroup !== group ||
        activeEntryGroup !== entryGroup || felicaBusy) return;
    const isNewPlacement = !boothCardPresent || boothCardIdm !== card.idm || boothCardPayload !== card.cardData?.payloadHex;
    boothCardPresent = true;
    boothCardIdm = card.idm;
    if (!isNewPlacement) return;
    boothCardPayload = card.cardData?.payloadHex;
    boothIdentityBlocked = true;
    diagnosisCardSnapshot = null;
    renderDiagnosisCardResults();
    const result = await lookupFelicaBinding(card);
    const binding = result.binding;
    if (!binding) {
      boothCardPatientCode = "";
      boothCardGroupId = "";
      setFelicaStatus(`カード ${card.idm.slice(-4)} 未登録`, "error");
      toast(result.cardLookupError || "受付登録されていないカードです。受付画面で登録してください。", true);
      await playFelicaFeedback("warning");
      await updateEntryVerificationUi();
      return;
    }
    if (String(binding.groupId) !== String(activeGroup?.id || "")) {
      boothCardPatientCode = "";
      boothCardGroupId = "";
      setFelicaStatus(`カード ${card.idm.slice(-4)} 別グループ`, "error");
      toast("現在とは別の予定グループに登録されたカードです。", true);
      await playFelicaFeedback("error");
      await updateEntryVerificationUi();
      return;
    }
    boothCardPatientCode = String(binding.patientCode || "");
    boothCardGroupId = String(binding.groupId || "");
    const currentCode = String(form.elements.namedItem("個人番号")?.value || "").trim();
    if (currentCode !== boothCardPatientCode) {
      if (entryGroupDirty) {
        setFelicaStatus("未登録入力あり", "error");
        toast("前の受診者に未登録の入力があります。登録または取消後にカードを置き直してください。", true);
        await playFelicaFeedback("warning");
        return;
      }
      await loadEntryForPersonalNumber(boothCardPatientCode);
    }
    boothIdentityBlocked = false;
    acceptFelicaSnapshot(result);
    setFelicaStatus(`カード ${card.idm.slice(-4)} 受診者表示中`, "ready");
    await playFelicaFeedback("success");
    toast(`個人番号 ${boothCardPatientCode} を表示しました`);
    await updateEntryVerificationUi();
    if (activeEntryGroup === "採血") requestAnimationFrame(() => bloodTubeBarcode?.focus());
  } catch {
    if (boothCardPresent) {
      boothCardPresent = false;
      boothCardIdm = "";
      boothCardPatientCode = "";
      boothCardGroupId = "";
      setFelicaStatus("FeliCa接続可・カード待機", "ready");
      await updateEntryVerificationUi();
    }
  } finally {
    felicaPollBusy = false;
  }
}

function setReceptionState(state, title, detail) {
  if (!receptionState) return;
  receptionState.dataset.state = state;
  receptionState.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>`;
}

async function lookupReceptionPatient() {
  receptionWaitToken += 1;
  const code = String(receptionPatientCode?.value || "").trim();
  if (!activeGroup) {
    setReceptionState("error", "予定グループが未選択です", "予定管理から今回の健診グループを開いてください。" );
    return;
  }
  if (!code) {
    setReceptionState("error", "個人番号を入力してください", "受診票のバーコードを読み取ることもできます。" );
    receptionPatientCode?.focus();
    return;
  }
  const planned = await getPlannedPatient(code);
  const record = planned ? null : await findRecordByPatient(code);
  const recordData = record ? await assembleRecordData(record) : null;
  const data = planned ? plannedToData(planned) : recordData;
  if (!data) {
    receptionPatient = null;
    renderReceptionPatient();
    setReceptionState("error", "受診予定者が見つかりません", "個人番号と選択中の予定グループを確認してください。" );
    return;
  }
  receptionPatient = {
    patientCode: code,
    name: data["氏名"] || "",
    kana: data["カナ氏名"] || "",
    sex: data["性別名称"] || "",
    birthDate: data["生年月日"] || ""
  };
  renderReceptionPatient();
  const existing = await getTodayReception(code);
  setReceptionState(
    existing ? "warning" : "ready",
    existing ? "この受診者は受付済みです" : "受診者を確認してください",
    existing ? `${formatVerificationDate(existing.receivedAt)}　${existing.method === "felica" ? "FeliCa受付" : "カードなし受付"}` : "氏名・性別・生年月日が正しければ受付方法を選択します。"
  );
}

async function handleReceptionFelicaTag() {
  const armButton = document.querySelector("#armReceptionCard");
  if (felicaBusy || armButton?.disabled) return;
  try {
    const card = await readFelicaCard();
    if (receptionPatient) {
      receptionWaitToken += 1;
      await initializeReceptionCard(card);
      return;
    }
    const result = await lookupFelicaBinding(card);
    const binding = result.binding;
    if (!binding) {
      setReceptionState("warning", "未登録のカードです", "受診票の個人番号を読み取るか、手入力して受診者を選択してください。" );
      await playFelicaFeedback("warning");
      return;
    }
    if (String(binding.groupId) !== String(activeGroup?.id || "")) {
      setReceptionState("error", "別の予定グループのカードです", "現在の予定グループを確認してください。" );
      await playFelicaFeedback("error");
      return;
    }
    if (receptionPatientCode) receptionPatientCode.value = String(binding.patientCode || "");
    await lookupReceptionPatient();
    setFelicaStatus(`カード ${card.idm.slice(-4)} 受付済`, "ready");
    await playFelicaFeedback("success");
  } catch (error) {
    await playFelicaFeedback("error");
    setReceptionState("error", "カードを読み取れませんでした", error.message || "カードを当て直してください。" );
  }
}

function renderReceptionPatient() {
  const panel = document.querySelector("#receptionPatient");
  if (!panel) return;
  panel.hidden = !receptionPatient;
  receptionActions.hidden = !receptionPatient;
  document.querySelector("#receptionPatientKana").textContent = receptionPatient?.kana || "";
  document.querySelector("#receptionPatientName").textContent = receptionPatient?.name || "氏名未登録";
  document.querySelector("#receptionPatientCodeDisplay").textContent = receptionPatient?.patientCode || "";
  document.querySelector("#receptionPatientSex").textContent = receptionPatient?.sex || "未登録";
  document.querySelector("#receptionPatientBirth").textContent = receptionPatient?.birthDate || "未登録";
}

async function armReceptionCard() {
  if (!receptionPatient || felicaBusy) return;
  const button = document.querySelector("#armReceptionCard");
  const token = ++receptionWaitToken;
  button.disabled = true;
  setReceptionState("waiting", "カードを置いてください", "PaSoRiにカードを置くと自動的に初期化して受付します。" );
  const deadline = Date.now() + 60000;
  while (token === receptionWaitToken && Date.now() < deadline) {
    try {
      await felicaRequest("/health");
      felicaHelperReady = true;
      const card = await felicaRequest("/card/read", {});
      if (token !== receptionWaitToken) return;
      await initializeReceptionCard(card);
      button.disabled = false;
      return;
    } catch (error) {
      if (error.status && error.status !== 500) {
        setReceptionState("error", "カード受付を完了できません", error.message || "カードを置き直してください。" );
        button.disabled = false;
        return;
      }
      await delay(900);
    }
  }
  if (token === receptionWaitToken) {
    setReceptionState("error", "カードを確認できませんでした", "補助アプリとPaSoRiを確認するか、カードなしで受付してください。" );
  }
  button.disabled = false;
}

async function initializeReceptionCard(card) {
  felicaBusy = true;
  try {
    const patient = receptionPatient;
    const group = activeGroup;
    if (!patient || !group?.scheduledDate) throw new Error("予定管理で今回の予定日を設定してください。");
    const bindingResult = await lookupFelicaBinding(card, { reception: true });
    const previous = bindingResult.binding;
    const samePatient = previous?.patientCode === patient.patientCode && previous?.groupId === String(group.id);
    if (!samePatient) {
      const confirmed = window.confirm("カードを今回の受診者に登録します。カードに前回の検査結果がある場合は消去されます。続行しますか？");
      if (!confirmed) {
        setReceptionState("warning", "カードの再登録を中止しました", "別のカードを置くか、カードなしで受付してください。" );
        await playFelicaFeedback("warning");
        return;
      }
    }
    if (patient !== receptionPatient || group !== activeGroup) throw new Error("受診者または予定グループが変わりました。");
    setReceptionState("writing", "カードを初期化しています", "カードを動かさないでください。" );
    const payload = encodeFelicaExamPayload({
      groupId: String(activeGroup.id),
      patientCode: receptionPatient.patientCode,
      scheduledDate: activeGroup.scheduledDate || "",
      groupValues: []
    });
    const writeRequest = {
      idm: card.idm,
      payloadHex: bytesToHex(payload),
      allowWrite: true,
      confirmation: "WRITE_AND_VERIFY"
    };
    if (!samePatient) {
      await felicaRequest("/card/write", writeRequest);
      await felicaRequest("/card/write", writeRequest);
    }
    const verifiedCard = await readFelicaCard();
    if (String(verifiedCard.idm || "").toUpperCase() !== String(card.idm || "").toUpperCase()) {
      throw new Error("書込み確認中に別のカードへ置き換わりました。");
    }
    const verified = decodeFelicaExamPayload(await readFelicaPayload(verifiedCard));
    const expectedPatientHash = patientHashFor(String(activeGroup.id), receptionPatient.patientCode);
    if (patient !== receptionPatient || group !== activeGroup || verified.patientHash !== expectedPatientHash ||
        verified.eventHash !== eventHashFor(group.id) || verified.scheduledDate !== group.scheduledDate) {
      throw new Error("書込み後のカードに別の受診者情報が記録されています。カードを使用停止にしてください。");
    }
    await felicaRequest("/binding/save", {
      idm: card.idm,
      patientCode: receptionPatient.patientCode,
      groupId: String(activeGroup.id),
      overwrite: true
    });
    await saveReception("felica", card.idm);
    setFelicaStatus(`カード ${card.idm.slice(-4)} 登録済`, "ready");
    setReceptionState("complete", "受付完了・カードを渡してください", `カード末尾 ${card.idm.slice(-4)}　書込みと再読取り検証が完了しました。` );
    await playFelicaFeedback("success");
    finishReceptionAfterDelay();
  } catch (error) {
    await playFelicaFeedback("error");
    setReceptionState("error", "カード受付に失敗しました", `${error.message || "カードを置き直してください。"} 端末には受付完了として記録していません。` );
  } finally {
    felicaBusy = false;
  }
}

async function receiveReceptionWithoutCard() {
  if (!receptionPatient) return;
  receptionWaitToken += 1;
  await saveReception("no_card", "");
  setReceptionState("complete", "カードなしで受付しました", "各検査では受診票の個人番号を読み取ってください。" );
  finishReceptionAfterDelay();
}

async function saveReception(method, cardIdm) {
  const now = new Date().toISOString();
  const existing = await getTodayReception(receptionPatient.patientCode);
  await put(RECEPTIONS, {
    id: existing?.id || receptionId(receptionPatient.patientCode),
    entityType: "reception",
    scheduleGroupId: activeGroup.id,
    scheduleGroupName: activeGroup.name || "",
    patientCode: receptionPatient.patientCode,
    patientName: receptionPatient.name,
    patientKana: receptionPatient.kana,
    sex: receptionPatient.sex,
    birthDate: receptionPatient.birthDate,
    method,
    cardIdm: cardIdm || "",
    receivedAt: now,
    receivedDate: localIsoDate(new Date()),
    firstReceivedAt: existing?.firstReceivedAt || now,
    deviceId: await getSyncDeviceId(),
    updatedAt: now,
    syncState: "pending"
  });
  await refreshReceptionRows();
  if (navigator.onLine) syncAndRefresh({ force: true }).catch(() => {});
}

function receptionId(patientCode) {
  return `reception::${activeGroup?.id || "nogroup"}::${localIsoDate(new Date())}::${patientCode}`;
}

function legacyReceptionId(patientCode) {
  return `reception::${activeGroup?.id || "nogroup"}::${patientCode}`;
}

function receptionDate(item) {
  if (item?.receivedDate) return String(item.receivedDate);
  const receivedAt = new Date(item?.receivedAt || "");
  return Number.isNaN(receivedAt.getTime()) ? "" : localIsoDate(receivedAt);
}

async function getTodayReception(patientCode) {
  const current = await getOne(RECEPTIONS, receptionId(patientCode));
  if (current) return current;
  const legacy = await getOne(RECEPTIONS, legacyReceptionId(patientCode));
  return receptionDate(legacy) === localIsoDate(new Date()) ? legacy : null;
}

async function refreshReceptionRows() {
  const rows = document.querySelector("#receptionRows");
  if (!rows) return;
  const today = localIsoDate(new Date());
  const items = (await getAll(RECEPTIONS))
    .filter((item) => !activeGroup || item.scheduleGroupId === activeGroup.id)
    .filter((item) => receptionDate(item) === today)
    .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));
  document.querySelector("#receptionCount").textContent = `${items.length}人`;
  rows.innerHTML = items.length ? items.map((item) => `<tr>
    <td>${escapeHtml(formatTime(item.receivedAt))}</td>
    <td>${escapeHtml(item.patientCode)}</td>
    <td><span class="patient-name-lines"><small>${escapeHtml(item.patientKana || "")}</small><strong>${escapeHtml(item.patientName || "")}</strong></span></td>
    <td>${item.method === "felica" ? "FeliCa" : "カードなし"}</td>
    <td>${item.cardIdm ? escapeHtml(item.cardIdm.slice(-4)) : "－"}</td>
  </tr>`).join("") : '<tr><td colspan="5">受付済みの受診者はいません。</td></tr>';
  const label = document.querySelector("#receptionGroupLabel");
  if (label) label.textContent = activeGroup ? `${activeGroup.name}${activeGroup.scheduledDate ? ` / ${activeGroup.scheduledDate}` : ""}` : "予定グループ未選択";
}

function formatTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

function finishReceptionAfterDelay() {
  const completedPatientCode = receptionPatient?.patientCode || "";
  window.setTimeout(() => {
    if (receptionPatient?.patientCode === completedPatientCode) resetReceptionWorkflow();
  }, 1800);
}

function resetReceptionWorkflow() {
  receptionWaitToken += 1;
  receptionPatient = null;
  if (receptionPatientCode) receptionPatientCode.value = "";
  renderReceptionPatient();
  setReceptionState("idle", "個人番号を読み取ってください", "受診票のバーコード、または手入力で検索します。" );
  receptionPatientCode?.focus();
}

function delay(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function setRecoveryState(state, title, detail) {
  if (!recoveryState) return;
  recoveryState.dataset.state = state;
  recoveryState.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>`;
}

function refreshRecoveryView() {
  const label = document.querySelector("#recoveryGroupLabel");
  if (label) label.textContent = activeGroup
    ? `${activeGroup.name}${activeGroup.scheduledDate ? ` / ${activeGroup.scheduledDate}` : ""}`
    : "予定グループ未選択";
  renderRecoveryRows();
}

async function recoverFromFelicaCard() {
  const button = document.querySelector("#scanRecoveryCard");
  if (!activeGroup) {
    setRecoveryState("error", "予定グループが未選択です", "予定CSVを取り込み、予定管理から対象グループを開いてください。" );
    return;
  }
  if (felicaBusy) return;
  felicaBusy = true;
  button.disabled = true;
  setRecoveryState("reading", "カードを読み取っています", "復元が完了するまでカードを動かさないでください。" );
  let cardIdm = "";
  try {
    const backup = await felicaRequest("/card/backup", {});
    cardIdm = String(backup.idm || "");
    const slot = extractFelicaExamPayload(backup.blocks);
    const versionKey = `${cardIdm}:${slot.sequence}`;
    if (recoveredCardVersions.has(versionKey)) {
      setRecoveryState("warning", "このカードは読取済みです", `カード末尾 ${cardIdm.slice(-4)} / 世代 ${slot.sequence}` );
      await playFelicaFeedback("warning");
      return;
    }
    const decoded = decodeFelicaExamPayload(slot.payload);
    if (decoded.version >= 2 && (decoded.eventHash !== eventHashFor(activeGroup.id) ||
        decoded.scheduledDate !== (activeGroup.scheduledDate || ""))) throw new Error("カードと予定グループの健診情報が一致しません。");
    if (!decoded.groupValues.length) throw new Error("受付情報だけのカードで、復元できる検査値がありません。");
    const patients = (await getAll(SCHEDULE_PATIENTS)).filter((patient) => patient.groupId === activeGroup.id);
    const matches = patients.filter((patient) => patientHashFor(activeGroup.id, patient["受診者コード"] || "") === decoded.patientHash);
    if (!matches.length) throw new Error("予定者リストに一致する受診者がいません。正しい予定CSVとグループを選択してください。");
    if (matches.length > 1) throw new Error("照合値が重複しました。個人番号を自動特定できません。");
    const patient = matches[0];
    const patientData = plannedToData(patient);
    const patientCode = patientData["個人番号"];
    const now = new Date().toISOString();
    const restoredAt = decoded.updatedAt || now;
    const existingRecord = await findRecordByPatient(patientCode);
    const record = {
      id: existingRecord?.id || stableRecordId(activeGroup.id, patientCode),
      entityType: "record_header",
      createdAt: existingRecord?.createdAt || now,
      updatedAt: now,
      syncState: "pending",
      lastSyncError: "",
      scheduleGroupId: activeGroup.id,
      scheduleGroupName: activeGroup.name || "",
      patientCode,
      patientKey: `${activeGroup.id}::${patientCode}`,
      data: { ...patientData, ...(existingRecord?.data || {}), "個人番号": patientCode }
    };
    await put(STORE, record);
    const existingGroups = new Map((await getGroupValuesForRecord(record)).map((item) => [item.groupKey, item]));
    for (const restored of decoded.groupValues) {
      const existing = existingGroups.get(restored.groupKey);
      const definition = getProgressGroup(restored.groupKey);
      await put(EXAM_GROUP_VALUES, {
        id: stableGroupValueId(recordPatientKey(record), restored.groupKey),
        entityType: "exam_group_value",
        recordId: record.id,
        tenantId: "local",
        scheduleGroupId: activeGroup.id,
        scheduleGroupName: activeGroup.name || "",
        patientCode,
        patientKey: `${activeGroup.id}::${patientCode}`,
        groupKey: restored.groupKey,
        groupLabel: definition?.label || restored.groupKey,
        values: { ...(existing?.values || {}), ...restored.values },
        version: (existing?.version || 0) + 1,
        verificationStatus: "confirmed",
        verificationUpdatedAt: restoredAt,
        registeredAt: existing?.registeredAt || restoredAt,
        confirmedAt: restoredAt,
        recoveredFromFelicaAt: now,
        recoveredCardIdmSuffix: cardIdm.slice(-4),
        updatedAt: now,
        syncState: "pending"
      });
    }
    const assembled = await assembleRecordData(record);
    await saveProgressSummary(record, assembled, now);
    try {
      await felicaRequest("/binding/save", { idm: cardIdm, patientCode, groupId: String(activeGroup.id), overwrite: true });
    } catch {
      // The exam records are already restored; binding can be rebuilt later without losing them.
    }
    await put(RECEPTIONS, {
      id: receptionId(patientCode), entityType: "reception", scheduleGroupId: activeGroup.id,
      scheduleGroupName: activeGroup.name || "", patientCode, patientName: patientData["氏名"] || "",
      patientKana: patientData["カナ氏名"] || "", sex: patientData["性別名称"] || "",
      birthDate: patientData["生年月日"] || "", method: "felica", cardIdm, receivedAt: now,
      receivedDate: localIsoDate(new Date()), firstReceivedAt: now,
      deviceId: await getSyncDeviceId(), updatedAt: now, syncState: "pending"
    });
    recoveredCardVersions.add(versionKey);
    recoveryResults.unshift({ time: now, patientCode, name: patientData["氏名"] || "", groups: decoded.groupValues.length, card: cardIdm.slice(-4), result: "復元済" });
    renderRecoveryRows();
    await refreshRows();
    setRecoveryState("complete", "復元しました", `${patientCode} ${patientData["氏名"] || ""} / ${decoded.groupValues.length}検査グループ` );
    await playFelicaFeedback("success");
  } catch (error) {
    await playFelicaFeedback("error");
    recoveryResults.unshift({ time: new Date().toISOString(), patientCode: "", name: "", groups: 0, card: cardIdm.slice(-4), result: error.message || "復元失敗", error: true });
    renderRecoveryRows();
    setRecoveryState("error", "復元できませんでした", error.message || "カードを置き直してください。" );
  } finally {
    button.disabled = false;
    felicaBusy = false;
  }
}

function renderRecoveryRows() {
  const rows = document.querySelector("#recoveryRows");
  if (!rows) return;
  document.querySelector("#recoveryCount").textContent = `${recoveryResults.filter((item) => !item.error).length}件`;
  rows.innerHTML = recoveryResults.length ? recoveryResults.map((item) => `<tr class="${item.error ? "recovery-error-row" : ""}">
    <td>${escapeHtml(formatTime(item.time))}</td><td>${escapeHtml(item.patientCode)}</td><td>${escapeHtml(item.name)}</td>
    <td>${item.groups ? `${item.groups}グループ` : "－"}</td><td>${escapeHtml(item.card || "－")}</td><td>${escapeHtml(item.result)}</td>
  </tr>`).join("") : '<tr><td colspan="6">まだカードを読み取っていません。</td></tr>';
}

async function writeConfirmedExamSnapshotToFelica(groupKey) {
  if (felicaBusy) return { written: false, reason: "busy" };
  try {
    await felicaRequest("/health");
    felicaHelperReady = true;
    setFelicaStatus("FeliCa接続可", "ready");
  } catch (error) {
    felicaHelperReady = false;
    setFelicaStatus("FeliCa補助アプリ未起動", "error");
    return { written: false, reason: "helper-unavailable", error };
  }
  const record = await getCurrentRecord();
  if (!record) return { written: false, reason: "record-unavailable" };
  const patientCode = String(record.patientCode || record.data?.["個人番号"] || "").trim();
  const groupId = String(record.scheduleGroupId || activeGroup?.id || "").trim();
  if (!patientCode || !groupId) return { written: false, reason: "identity-unavailable" };

  felicaBusy = true;
  try {
    setFelicaStatus("カードを確認中...", "ready");
    const card = await readFelicaCard();
    const bindingResult = await lookupFelicaBinding(card);
    const binding = bindingResult.binding;
    if (!binding) {
      throw new Error("このカードは受診者に未登録です。受付画面でカード受付を先に行ってください");
    }
    if (String(binding.patientCode) !== patientCode || String(binding.groupId) !== groupId) {
      throw new Error("このカードは表示中の受診者に登録されていません");
    }
    const groupValues = await getGroupValuesForRecord(record);
    const payload = mergeFelicaExamGroup(await readFelicaPayload(card), groupKey, {
      groupId,
      patientCode,
      scheduledDate: activeGroup?.scheduledDate || "",
      groupValues
    });
    const result = await felicaRequest("/card/write", {
      idm: card.idm,
      payloadHex: bytesToHex(payload),
      allowWrite: true,
      confirmation: "WRITE_AND_VERIFY"
    });
    const writtenAt = new Date().toISOString();
    const currentItem = groupValues.find((item) => item.groupKey === groupKey);
    if (currentItem) {
      await put(EXAM_GROUP_VALUES, {
        ...currentItem,
        felicaWrittenAt: writtenAt,
        felicaIdmSuffix: card.idm.slice(-4),
        felicaSequence: result.sequence ?? result.activeSequence ?? ""
      });
    }
    setFelicaStatus(`カード ${card.idm.slice(-4)} 反映済`, "ready");
    return { written: true, result, payloadBytes: payload.length };
  } catch (error) {
    setFelicaStatus("カード未反映", "error");
    return { written: false, reason: "write-failed", error };
  } finally {
    felicaBusy = false;
  }
}

function showFelicaSaveResult(result, successMessage) {
  if (result.written) {
    playFelicaFeedback("success");
    toast(`${successMessage} FeliCaにも保存しました（${result.payloadBytes}バイト）。`);
  } else if (result.reason === "helper-unavailable") {
    toast(`${successMessage} FeliCa補助アプリが未起動のため、カードには未反映です。`);
  } else {
    playFelicaFeedback("error");
    const detail = result.error?.message ? ` ${result.error.message}` : "";
    toast(`${successMessage} 端末には保存済みですが、FeliCaには反映できませんでした。${detail}`, true);
  }
}

function markDirtyFromEvent(event) {
  if (isProgrammaticChange) return;
  const target = event.target;
  if (!target?.name) return;
  if (target.form !== form && !questionnaireForm?.contains(target)) return;
  if (target.form === form && target.name === "個人番号") return;
  isDirty = true;
  if (target.form === form) {
    updateEntryGuidanceSelection();
    if (activeEntryGroup && target.closest?.(".section-block[data-group]")?.dataset.group === activeEntryGroup) {
      entryGroupDirty = true;
      updateEntryVerificationUi();
    }
  }
}

function rememberQuestionnaireChoiceState(event) {
  const input = getQuestionnaireChoiceFromEvent(event);
  if (input) questionnaireChoiceState.set(input, input.checked);
}

function toggleQuestionnaireChoice(event) {
  const input = getQuestionnaireChoiceFromEvent(event);
  if (!input) return;
  const wasChecked = questionnaireChoiceState.has(input) ? questionnaireChoiceState.get(input) : input.checked;
  setTimeout(() => {
    if (input.type === "radio") {
      questionnaireForm.querySelectorAll(`input[type="radio"][name="${cssEscape(input.name)}"]`).forEach((field) => {
        field.checked = field === input;
      });
    } else {
      input.checked = !wasChecked;
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, 0);
}

function getQuestionnaireChoiceFromEvent(event) {
  const target = event.target;
  if (!target || !questionnaireForm?.contains(target)) return null;
  const input = target.matches?.("input[type='checkbox'], input[type='radio']")
    ? target
    : target.closest?.("label.choice")?.querySelector("input[type='checkbox'], input[type='radio']");
  return input && questionnaireForm.contains(input) ? input : null;
}

function setupCollapsibleGroups() {
  document.querySelectorAll(".section-block[data-group]").forEach((section) => {
    section.classList.add("collapsible-group");
    const heading = section.querySelector("h2");
    if (!heading || heading.querySelector(".group-toggle")) return;
    const button = document.createElement("button");
    button.className = "group-toggle";
    button.type = "button";
    button.addEventListener("click", () => setGroupCollapsed(section, !section.classList.contains("is-collapsed")));
    heading.appendChild(button);
    const saved = localStorage.getItem(groupStorageKey(section.dataset.group));
    setGroupCollapsed(section, saved === "closed", false);
  });
  setupXraySubgroups();
}

function setupXraySubgroups() {
  document.querySelectorAll("[data-xray-subgroup]").forEach((panel) => {
    const button = panel.querySelector(".xray-subgroup-toggle");
    if (!button) return;
    button.addEventListener("click", () => {
      setXraySubgroupCollapsed(panel, !panel.classList.contains("is-collapsed"));
    });
    const saved = localStorage.getItem(`xray-subgroup:${panel.dataset.xraySubgroup}`);
    setXraySubgroupCollapsed(panel, saved !== "open", false);
  });
}

function setXraySubgroupCollapsed(panel, collapsed, persist = true) {
  panel.classList.toggle("is-collapsed", collapsed);
  const button = panel.querySelector(".xray-subgroup-toggle");
  if (button) {
    button.textContent = collapsed ? "開く" : "閉じる";
    button.setAttribute("aria-expanded", String(!collapsed));
  }
  if (persist) {
    localStorage.setItem(`xray-subgroup:${panel.dataset.xraySubgroup}`, collapsed ? "closed" : "open");
  }
}

function setGroupCollapsed(section, collapsed, persist = true) {
  section.classList.toggle("is-collapsed", collapsed);
  const button = section.querySelector(".group-toggle");
  if (button) {
    button.textContent = collapsed ? "開く" : "閉じる";
    button.setAttribute("aria-expanded", String(!collapsed));
  }
  if (persist) {
    localStorage.setItem(groupStorageKey(section.dataset.group), collapsed ? "closed" : "open");
  }
}

function setAllGroupsCollapsed(collapsed) {
  document.querySelectorAll(".section-block[data-group]").forEach((section) => {
    setGroupCollapsed(section, collapsed);
  });
}

function groupStorageKey(group) {
  return `exam-group:${group}`;
}

function handleExclusiveCheckboxes(event) {
  const target = event.target;
  if (!target.matches("input[type='checkbox'][data-exclusive]") || !target.checked) return;
  form.querySelectorAll("input[type='checkbox'][data-exclusive]").forEach((input) => {
    if (input.name !== target.name) return;
    if (input !== target) input.checked = false;
  });
}

async function switchView(view) {
  const currentView = document.body.dataset.view || "entry";
  if (currentView === "mobile" && view !== "mobile" && mobileDirtyGroups.size) {
    const discard = window.confirm("スマホ入力に未確定の検査値があります。\n入力を破棄して移動しますか？");
    if (!discard) return false;
    mobileDirtyGroups.clear();
    hydrateMobileExamFields();
  }
  if (currentView === "reception" && view !== "reception") receptionWaitToken += 1;
  if (currentView === "entry" && view !== "entry" && entryGroupDirty && isVerifiableEntryGroup(activeEntryGroup)) {
    const shouldRegister = window.confirm("この検査には未登録の変更があります。\n登録して画面を移動しますか？");
    if (shouldRegister) {
      if (!(await registerActiveEntryGroup({ silent: true }))) return false;
    } else {
      discardCurrentUnsavedInput();
    }
  }
  if (view === "questionnaire" && currentView !== "questionnaire") {
    await loadQuestionnaireForCurrentPatient({ force: true });
  }
  document.body.dataset.view = view;
  updateViewTitle(view);
  if (view === "entry") showEntryMenu();
  if (view === "mobile") await prepareMobileExamView();
  document.querySelectorAll("button[data-view]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === view);
  });
  document.querySelectorAll(".view").forEach((panel) => {
    panel.classList.toggle("is-visible", panel.id === `${view}View`);
  });
  if (navigator.onLine) await syncAndRefresh();
  if (view === "records") await refreshRows();
  if (view === "reception") {
    await refreshReceptionRows();
    requestAnimationFrame(() => receptionPatientCode?.focus());
  }
  if (view === "schedules") {
    await refreshScheduleRows();
    refreshRecoveryView();
  }
  if (view === "sync") {
    await refreshCleanupSummary();
  }
  if (view === "questionnaire") await updateQuestionnaireSexRules();
  if (view === "guidance") {
    hydrateGuidanceFromEntry(false);
    updateGuidanceSelection();
  }
  return true;
}

function updateViewTitle(view) {
  const titles = {
    reception: "受付",
    entry: "入力",
    mobile: "入力",
    records: "一覧",
    questionnaire: "問診",
    guidance: "保健指導",
    schedules: "予定管理",
    sync: "設定"
  };
  const title = titles[view] || "入力";
  const heading = document.querySelector("#currentViewTitle");
  if (heading) heading.textContent = title;
  document.title = `出張健診 ${title}`;
}

function isSmartphoneDevice() {
  if (navigator.userAgentData?.mobile === true) return true;
  if (/iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent || "")) return true;
  return window.matchMedia("(max-width: 640px)").matches;
}

async function prepareMobileExamView() {
  const code = String(form.elements.namedItem("個人番号")?.value || "").trim();
  if (!code) {
    mobilePatientChangeActive = false;
    updateMobileBackButton();
    mobilePatientLookup.hidden = false;
    mobileExamWorkspace.hidden = true;
    requestAnimationFrame(() => mobilePatientCode?.focus());
    return;
  }
  mobilePatientLookup.hidden = true;
  mobileExamWorkspace.hidden = false;
  mobilePatientChangeActive = false;
  updateMobileBackButton();
  hydrateMobilePatientLine();
  hydrateMobileExamFields();
  await selectMobileExamGroup(activeMobileGroup);
}

async function loadMobilePatient() {
  const code = String(mobilePatientCode?.value || "").trim();
  if (!code) {
    toast("個人番号を入力してください。", true);
    mobilePatientCode?.focus();
    return;
  }
  if (mobileDirtyGroups.size && !window.confirm("未確定の検査値を破棄して受診者を変更しますか？")) return;
  mobileDirtyGroups.clear();
  await loadEntryForPersonalNumber(code);
  mobilePatientLookup.hidden = true;
  mobileExamWorkspace.hidden = false;
  mobilePatientChangeActive = false;
  updateMobileBackButton();
  hydrateMobilePatientLine();
  hydrateMobileExamFields();
  await selectMobileExamGroup(activeMobileGroup);
  return true;
}

function changeMobilePatient() {
  if (mobileDirtyGroups.size && !window.confirm("未確定の検査値を破棄して受診者を変更しますか？")) return;
  mobileDirtyGroups.clear();
  mobilePatientChangeActive = true;
  updateMobileBackButton();
  mobileExamWorkspace.hidden = true;
  mobilePatientLookup.hidden = false;
  if (mobilePatientCode) mobilePatientCode.value = "";
  requestAnimationFrame(() => mobilePatientCode?.focus());
}

function updateMobileBackButton() {
  const button = document.querySelector("#backFromMobileExam");
  if (button) button.textContent = mobilePatientChangeActive ? "検査画面へ戻る" : "入力画面へ戻る";
}

function hydrateMobilePatientLine() {
  const values = {
    mobileIdentityCode: form.elements.namedItem("個人番号")?.value || "",
    mobileIdentityKana: form.elements.namedItem("カナ氏名")?.value || "",
    mobileIdentityName: form.elements.namedItem("氏名")?.value || "",
    mobileIdentitySex: form.elements.namedItem("性別名称")?.value || "",
    mobileIdentityBirth: formatMobileIdentityBirth(form.elements.namedItem("生年月日")?.value)
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.querySelector(`#${id}`);
    if (element) element.textContent = value || "--";
  });
}

function hydrateEntryCompactPatientLine() {
  const line = document.querySelector("#entryCompactPatientLine");
  if (!line) return;
  const visible = document.body.classList.contains("native-android-app") &&
    (activeEntryGroup === "採血" || activeEntryGroup === "診察");
  line.hidden = !visible;
  if (!visible) return;
  const values = {
    entryCompactIdentityCode: form.elements.namedItem("個人番号")?.value || "",
    entryCompactIdentityKana: form.elements.namedItem("カナ氏名")?.value || "",
    entryCompactIdentityName: form.elements.namedItem("氏名")?.value || "",
    entryCompactIdentitySex: form.elements.namedItem("性別名称")?.value || "",
    entryCompactIdentityBirth: formatMobileIdentityBirth(form.elements.namedItem("生年月日")?.value)
  };
  Object.entries(values).forEach(([id, value]) => {
    const element = document.querySelector(`#${id}`);
    if (element) element.textContent = value || "--";
  });
}

function hydrateMobileExamFields() {
  mobileExamForm?.querySelectorAll("[data-mobile-field]").forEach((input) => {
    input.value = getEntryFormFieldValue(input.dataset.mobileField);
  });
  updateMobileBmi();
  renderMobileResultValues();
}

async function selectMobileExamGroup(groupKey) {
  if (!MOBILE_EXAM_GROUPS[groupKey]) return;
  activeMobileGroup = groupKey;
  const title = document.querySelector("#mobileExamTitle");
  if (title) title.textContent = MOBILE_EXAM_GROUPS[groupKey].label;
  renderMobileCompactPanel(groupKey);
  document.querySelectorAll("[data-mobile-group]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mobileGroup === groupKey);
  });
  document.querySelectorAll("[data-mobile-panel]").forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.mobilePanel === groupKey);
  });
  hydrateMobileExamFields();
  renderMobileResultValues();
  await updateMobileExamStatus();
}

function handleMobileExamInput(event) {
  const input = event.target.closest?.("[data-mobile-field]");
  if (!input) return;
  if (input.matches('input[inputmode="numeric"], input[inputmode="decimal"]')) sanitizeMobileNumericInput(input);
  const group = Object.entries(MOBILE_EXAM_GROUPS)
    .find(([, definition]) => definition.fields.some((field) => field.key === input.dataset.mobileField))?.[0];
  if (group) mobileDirtyGroups.add(group);
  updateMobileBmi();
  renderMobileResultValues();
  const confirmButton = document.querySelector("#confirmMobileExam");
  if (confirmButton) {
    confirmButton.textContent = MOBILE_EXAM_GROUPS[activeMobileGroup]?.patientReview ? "確認して確定" : "登録";
  }
}

function getEntryFormFieldValue(fieldName) {
  const fields = Array.from(form.elements).filter((field) => field.name === fieldName);
  const choices = fields.filter((field) => field.type === "checkbox" || field.type === "radio");
  if (choices.length) return choices.find((field) => field.checked)?.value || "";
  return String(fields[0]?.value || "");
}

function setEntryFormFieldValue(fieldName, value) {
  Array.from(form.elements).filter((field) => field.name === fieldName).forEach((field) => {
    if (field.type === "checkbox" || field.type === "radio") {
      field.checked = Boolean(value) && field.value === value;
    } else {
      field.value = value;
    }
  });
}

function formatMobileIdentityBirth(value) {
  const date = String(value || "").trim();
  const match = /^(\d{4})(?:[-/](\d{1,2})[-/](\d{1,2})|(\d{2})(\d{2}))$/.exec(date);
  if (!match) return date;
  const [, year, month, day, compactMonth, compactDay] = match;
  return `${year}/${(month || compactMonth).padStart(2, "0")}/${(day || compactDay).padStart(2, "0")}生`;
}

function renderMobileCompactPanel(groupKey) {
  const panel = document.querySelector("#mobileCompactPanel");
  const definition = MOBILE_EXAM_GROUPS[groupKey];
  if (!panel || !definition?.compact) return;
  panel.dataset.mobilePanel = groupKey;
  panel.innerHTML = '<div class="mobile-compact-grid"></div>';
  const grid = panel.querySelector(".mobile-compact-grid");
  definition.fields.forEach((field) => {
    const label = document.createElement("label");
    if (field.type === "textarea") label.classList.add("mobile-compact-wide");
    const title = document.createElement("span");
    title.textContent = field.label;
    label.appendChild(title);
    let control;
    if (field.type === "select") {
      control = document.createElement("select");
      control.appendChild(new Option("未選択", ""));
      (field.options || []).forEach((option) => control.appendChild(new Option(option, option)));
    } else if (field.type === "textarea") {
      control = document.createElement("textarea");
      control.rows = field.rows || 4;
    } else {
      control = document.createElement("input");
      if (field.inputMode) control.inputMode = field.inputMode;
      if (field.maxlength) control.maxLength = field.maxlength;
      if (field.placeholder) control.placeholder = field.placeholder;
    }
    control.dataset.mobileField = field.key;
    label.appendChild(control);
    grid.appendChild(label);
  });
}

function sanitizeMobileNumericInput(input) {
  let value = String(input.value || "")
    .replace(/[０-９]/g, (character) => String(character.charCodeAt(0) - 0xFF10))
    .replace(/[．。]/g, ".")
    .replace(/[^0-9.]/g, "");
  const firstDot = value.indexOf(".");
  if (firstDot >= 0) value = value.slice(0, firstDot + 1) + value.slice(firstDot + 1).replaceAll(".", "");
  if (input.inputMode === "numeric") value = value.replaceAll(".", "");
  if (input.maxLength > 0) value = value.slice(0, input.maxLength);
  if (input.value !== value) input.value = value;
}

function getMobileFieldValue(fieldKey) {
  return String(mobileExamForm?.querySelector(`[data-mobile-field="${cssEscape(fieldKey)}"]`)?.value || "").trim();
}

function updateMobileBmi() {
  if (!mobileBmi) return;
  mobileBmi.textContent = calculateBmi(getMobileFieldValue("身長"), getMobileFieldValue("体重"));
}

function renderMobileResultValues() {
  const definition = MOBILE_EXAM_GROUPS[activeMobileGroup];
  const rows = definition.fields
    .map((field) => ({ ...field, value: getMobileFieldValue(field.key) }))
    .filter((field) => field.value);
  const confirmButton = document.querySelector("#confirmMobileExam");
  if (confirmButton) confirmButton.disabled = rows.length === 0;
}

async function updateMobileExamStatus() {
  const item = await getCurrentGroupValue(activeMobileGroup);
  const confirmed = groupVerificationState(item) === "confirmed" && !mobileDirtyGroups.has(activeMobileGroup);
  const confirmButton = document.querySelector("#confirmMobileExam");
  if (confirmButton) {
    const actionLabel = MOBILE_EXAM_GROUPS[activeMobileGroup]?.patientReview ? "確認して確定" : "登録";
    confirmButton.textContent = confirmed ? "登録済み" : actionLabel;
  }
}

async function confirmMobileExam() {
  if (!requireBoothIdentity()) return;
  const code = String(form.elements.namedItem("個人番号")?.value || "").trim();
  const definition = MOBILE_EXAM_GROUPS[activeMobileGroup];
  if (!code || !definition) {
    toast("受診者を選択してください。", true);
    return;
  }
  const values = Object.fromEntries(definition.fields.map((field) => [field.key, getMobileFieldValue(field.key)]));
  if (!Object.values(values).some(Boolean)) {
    toast("検査値を入力してください。", true);
    return;
  }
  if (showExamValueError(validateExamValues(values, activeMobileGroup), true)) return;
  setProgrammaticFormChange(() => {
    Object.entries(values).forEach(([fieldName, value]) => {
      setEntryFormFieldValue(fieldName, value);
    });
  });
  if (activeMobileGroup === "身体") updateEntryBmi();
  if (activeMobileGroup === "保健指導") updateEntryGuidanceSelection();
  const saved = await saveRecordData(formToRecord(), {
    silent: true,
    groupTarget: activeMobileGroup,
    verificationStatus: "confirmed"
  });
  if (!saved) return;
  mobileDirtyGroups.delete(activeMobileGroup);
  await updateMobileExamStatus();
  toast(definition.patientReview ? `${definition.label}を確認済みにしました。` : `${definition.label}を登録しました。`);
}

function showEntryMenu() {
  activeEntryGroup = "";
  delete document.body.dataset.entryGroup;
  entryGroupDirty = false;
  document.body.dataset.entryMode = "menu";
  document.querySelector("#entryGroupMenu")?.classList.remove("is-hidden");
  form.classList.remove("is-group-page");
  form.querySelectorAll(".section-block[data-group]").forEach((section) => {
    section.classList.remove("is-active-entry-group");
  });
  hydrateEntryCompactPatientLine();
  updateEntryMenuStatuses();
}

async function returnToEntryMenu(options = {}) {
  if (entryGroupDirty && isVerifiableEntryGroup(activeEntryGroup)) {
    const shouldRegister = window.confirm("この検査には未登録の変更があります。\n登録して検査選択へ戻りますか？");
    if (shouldRegister) {
      if (!(await registerActiveEntryGroup({ silent: true }))) {
        if (options.fromHistory) pushExamHistory(`entry:${activeEntryGroup}`);
        return;
      }
    } else {
      discardCurrentUnsavedInput();
    }
  }
  showEntryMenu();
  if (!options.fromHistory) replaceExamHistory("entry-menu");
}

async function returnFromMobileExam(options = {}) {
  if (mobilePatientChangeActive && !mobilePatientLookup.hidden) {
    mobilePatientChangeActive = false;
    updateMobileBackButton();
    mobilePatientLookup.hidden = true;
    mobileExamWorkspace.hidden = false;
    if (mobilePatientCode) mobilePatientCode.value = form.elements.namedItem("個人番号")?.value || "";
    hydrateMobilePatientLine();
    hydrateMobileExamFields();
    await selectMobileExamGroup(activeMobileGroup);
    return;
  }
  if (!(await switchView("entry"))) return;
  showEntryMenu();
  if (!options.fromHistory) replaceExamHistory("entry-menu");
  await updateEntryMenuStatuses();
  document.querySelector("#entryGroupMenu")?.scrollIntoView({ block: "start" });
}

async function openEntryGroup(groupKey) {
  if (isSmartphoneDevice() && MOBILE_EXAM_GROUPS[groupKey]) {
    activeMobileGroup = groupKey;
    pushExamHistory(`mobile:${groupKey}`);
    await switchView("mobile");
    return;
  }
  const section = form.querySelector(`.section-block[data-group="${cssEscape(groupKey)}"]`);
  if (!section) return;
  pushExamHistory(`entry:${groupKey}`);
  activeEntryGroup = groupKey;
  document.body.dataset.entryGroup = groupKey;
  entryGroupDirty = false;
  boothCardPresent = false;
  boothCardIdm = "";
  boothCardPatientCode = "";
  boothCardGroupId = "";
  document.body.dataset.entryMode = "group";
  document.querySelector("#entryGroupMenu")?.classList.add("is-hidden");
  form.classList.add("is-group-page");
  form.querySelectorAll(".section-block[data-group]").forEach((item) => {
    item.classList.toggle("is-active-entry-group", item === section);
  });
  setGroupCollapsed(section, false, false);
  const title = document.querySelector("#entryGroupTitle");
  const menuButton = document.querySelector(`button[data-entry-group="${cssEscape(groupKey)}"]`);
  if (title) title.textContent = menuButton?.dataset.entryLabel || groupKey;
  hydrateEntryCompactPatientLine();
  if (groupKey === "診察") await renderDiagnosisReference();
  if (groupKey === "採血") renderBloodConfirmationLog();
  await updateEntryVerificationUi();
  requestAnimationFrame(() => {
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    if (groupKey === "採血") bloodTubeBarcode?.focus();
  });
}

function getProgressGroup(groupKey) {
  return PROGRESS_GROUPS.find((group) => group.target === groupKey) || null;
}

function isVerifiableEntryGroup(groupKey) {
  return Boolean(getProgressGroup(groupKey));
}

async function getCurrentRecord() {
  if (editingId) return await getOne(STORE, editingId);
  return await findRecordByPatient(form.elements.namedItem("個人番号")?.value || "");
}

async function getCurrentGroupValue(groupKey) {
  const record = await getCurrentRecord();
  if (!record) return null;
  const values = await getGroupValuesForRecord(record);
  return values.find((item) => item.groupKey === groupKey) || null;
}

function groupVerificationState(item) {
  if (!item) return "empty";
  if (item.groupKey === "採血" && !String(item.values?.["採血確認"] || "").trim()) return "empty";
  if (item.verificationStatus === "confirmed") return "confirmed";
  return "draft";
}

function formatVerificationDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

async function updateEntryMenuStatuses() {
  const record = await getCurrentRecord();
  const groupValues = record ? await getGroupValuesForRecord(record) : [];
  const byGroup = new Map(groupValues.map((item) => [item.groupKey, item]));
  // The body also carries data-entry-group while a booth is open. Restrict this
  // selector to menu buttons so updating their status can never replace the page.
  document.querySelectorAll("button[data-entry-group]").forEach((button) => {
    const label = button.dataset.entryLabel || button.textContent.trim();
    if (!isVerifiableEntryGroup(button.dataset.entryGroup)) {
      button.textContent = label;
      return;
    }
    const state = groupVerificationState(byGroup.get(button.dataset.entryGroup));
    const statusLabel = state === "confirmed" ? (button.dataset.entryGroup === "採血" ? "済" : "確定") : state === "draft" ? "仮保存" : "未入力";
    button.innerHTML = `${escapeHtml(label)}<span class="entry-menu-status ${state}">${statusLabel}</span>`;
  });
}

async function updateEntryVerificationUi() {
  const panel = document.querySelector("#entryVerificationActions");
  const badge = document.querySelector("#entryVerificationBadge");
  const title = document.querySelector("#entryVerificationTitle");
  const detail = document.querySelector("#entryVerificationDetail");
  const registerButton = document.querySelector("#registerEntryGroup");
  const confirmButton = document.querySelector("#confirmEntryGroup");
  if (!panel || !isVerifiableEntryGroup(activeEntryGroup)) {
    if (panel) panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const item = await getCurrentGroupValue(activeEntryGroup);
  const state = entryGroupDirty ? "dirty" : groupVerificationState(item);
  const isBlood = activeEntryGroup === "採血";
  const bloodReady = isBlood && String(form.elements.namedItem("採血確認")?.value || item?.values?.["採血確認"] || "").trim() === "済";
  panel.className = `entry-verification-actions state-${state}`;
  badge.className = `verification-badge ${state}`;
  const cardNeedsWrite = activeBoothCanWriteFelica() && !item?.felicaWrittenAt;
  confirmButton.hidden = isBlood
    ? !(state === "draft" || (state === "confirmed" && cardNeedsWrite))
    : !(state === "confirmed" && cardNeedsWrite);
  confirmButton.textContent = isBlood ? "確認" : "カードに再反映";
  registerButton.hidden = isBlood || state === "confirmed";
  registerButton.textContent = "登録";
  if (state === "dirty") {
    badge.textContent = "未登録変更あり";
    title.textContent = "入力内容はまだ保存されていません";
    detail.textContent = "入力内容を確認し、「登録」を押してください。";
  } else if (state === "draft") {
    badge.textContent = "仮保存・未確定";
    title.textContent = "検査スタッフによる登録済みです";
    detail.textContent = isBlood && !bloodReady
      ? "採血管バーコードを読み取って、個人番号と一致することを確認してください。"
      : "検査結果に間違いがなければ「登録」を押してください。";
  } else if (state === "confirmed") {
    badge.textContent = isBlood ? "採血確認済み・確定" : "登録済み・確定";
    title.textContent = "この検査結果は最終確定されています";
    const cardStatus = item?.felicaWrittenAt
      ? ` FeliCa反映: ${formatVerificationDate(item.felicaWrittenAt)}（カード末尾 ${item.felicaIdmSuffix}）`
      : felicaHelperReady ? " FeliCaには未反映です。" : "";
    detail.textContent = `${formatVerificationDate(item?.confirmedAt || item?.updatedAt)} に確定しました。${cardStatus} 変更すると再確認が必要です。`;
  } else {
    badge.textContent = "未入力";
    title.textContent = "この検査結果は未登録です";
    detail.textContent = isBlood
      ? "採血管のバーコードを読み取ってください。一致したら仮保存します。"
      : "検査結果を入力して「登録」を押してください。";
  }
}

function activeGroupHasValue(data) {
  const group = getProgressGroup(activeEntryGroup);
  return group?.fields.some((field) => data[field] !== false && String(data[field] || "").trim());
}

async function registerActiveEntryGroup(options = {}) {
  if (!requireBoothIdentity()) return false;
  if (!isVerifiableEntryGroup(activeEntryGroup)) return false;
  normalizeFastingHours();
  const data = formToRecord();
  if (showExamValueError(validateExamValues(data, activeEntryGroup))) return false;
  if (!activeGroupHasValue(data)) {
    toast("この検査の入力値がありません。結果を入力してから登録してください。", true);
    return false;
  }
  const groupKey = activeEntryGroup;
  const saved = await saveRecordData(data, {
    silent: true,
    groupTarget: groupKey,
    verificationStatus: "confirmed"
  });
  if (!saved) return false;
  entryGroupDirty = false;
  await updateEntryVerificationUi();
  await updateEntryMenuStatuses();
  if (!options.silent && activeEntryGroup === groupKey && activeBoothCanWriteFelica()) {
    const cardResult = await writeConfirmedExamSnapshotToFelica(groupKey);
    showFelicaSaveResult(cardResult, `${groupKey}を登録しました。`);
    await updateEntryVerificationUi();
  } else if (!options.silent) {
    toast(`${groupKey}を登録しました。`);
  }
  return true;
}

async function confirmActiveEntryGroup() {
  if (!requireBoothIdentity()) return;
  if (!isVerifiableEntryGroup(activeEntryGroup) || entryGroupDirty) return;
  const currentData = formToRecord();
  if (showExamValueError(validateExamValues(currentData, activeEntryGroup))) return;
  const item = await getCurrentGroupValue(activeEntryGroup);
  const currentState = groupVerificationState(item);
  if (currentState === "confirmed") {
    if (activeBoothCanWriteFelica()) {
      const cardResult = await writeConfirmedExamSnapshotToFelica(activeEntryGroup);
      showFelicaSaveResult(cardResult, `${activeEntryGroup}を確認しました。`);
      await updateEntryVerificationUi();
    }
    return;
  }
  if (!item || currentState !== "draft") {
    toast("先に検査結果を登録してください。", true);
    return;
  }
  const data = currentData;
  if (activeEntryGroup === "採血") {
    if (String(data["採血確認"] || "").trim() !== "済") {
      showBloodBarcodeError("エラー　番号が一致しません");
      return;
    }
    await assignReceptionNumberIfEmpty(data);
  }
  const saved = await saveRecordData(data, {
    silent: true,
    groupTarget: activeEntryGroup,
    verificationStatus: "confirmed"
  });
  if (!saved) return;
  entryGroupDirty = false;
  await updateEntryVerificationUi();
  await updateEntryMenuStatuses();
  if (activeBoothCanWriteFelica()) {
    const cardResult = await writeConfirmedExamSnapshotToFelica(activeEntryGroup);
    showFelicaSaveResult(cardResult, `${activeEntryGroup}を確認済みにしました。`);
  } else {
    toast(`${activeEntryGroup}を確認済みにしました。`);
  }
  await updateEntryVerificationUi();
  focusPersonalNumberForNextPatient();
}

function handleBloodTubeBarcodeKeydown(event) {
  if (!['Enter', 'Tab'].includes(event.key)) return;
  const code = String(event.target.value || "").trim();
  if (!code) return;
  event.preventDefault();
  event.target.value = "";
  queueBloodTubeBarcode(code);
}

function queueBloodTubeBarcode(code) {
  bloodScanQueue = bloodScanQueue
    .then(() => processBloodTubeBarcode(code))
    .catch(() => {
      toast("採血管バーコードの保存に失敗しました。もう一度読み取ってください。", true);
    })
    .finally(() => {
      if (bloodTubeBarcode) bloodTubeBarcode.value = "";
      requestAnimationFrame(() => bloodTubeBarcode?.focus());
    });
  return bloodScanQueue;
}

async function processBloodTubeBarcode(scannedCode) {
  if (!requireBoothIdentity()) return;
  let openCode = String(form.elements.namedItem("個人番号")?.value || "").trim();
  if (!openCode) {
    await loadEntryForPersonalNumber(scannedCode);
    openCode = String(form.elements.namedItem("個人番号")?.value || "").trim();
  }
  const matched = Boolean(openCode) && scannedCode === openCode;
  if (!matched) {
    setProgrammaticFormChange(() => {
      form.elements.namedItem("採血確認").value = "";
    });
    renderBloodConfirmationLog();
    showBloodBarcodeError("エラー　番号が一致しません");
    await playFelicaFeedback("error");
    await updateEntryVerificationUi();
    return;
  }
  const confirmationLog = getBloodConfirmationLog();
  confirmationLog.push({
    code: scannedCode,
    confirmedAt: new Date().toISOString(),
    deviceId: await getSyncDeviceId()
  });
  const data = formToRecord();
  data["採血確認"] = "済";
  data["採血確認ログ"] = JSON.stringify(confirmationLog);
  setProgrammaticFormChange(() => {
    form.elements.namedItem("採血確認").value = "済";
    form.elements.namedItem("採血確認ログ").value = data["採血確認ログ"];
  });
  if (bloodBarcodeError) bloodBarcodeError.hidden = true;
  await assignReceptionNumberIfEmpty(data);
  const saved = await saveRecordData(data, {
    silent: true,
    groupTarget: "採血",
    verificationStatus: "confirmed"
  });
  if (saved) {
    await playFelicaFeedback("success");
    entryGroupDirty = false;
    renderBloodConfirmationLog();
    await updateEntryVerificationUi();
    await updateEntryMenuStatuses();
    toast(activeBoothCanWriteFelica() ? "採血管を確認しました。「確認」を押してください。" : "採血管を確認し、採血を確定しました。" );
  }
}

function getBloodConfirmationLog() {
  return normalizeBloodConfirmationLog(
    form.elements.namedItem("採血確認ログ")?.value,
    form.elements.namedItem("採血管バーコード履歴")?.value
  );
}

function getBloodConfirmationLogFromData(data) {
  return normalizeBloodConfirmationLog(data?.["採血確認ログ"], data?.["採血管バーコード履歴"]);
}

function normalizeBloodConfirmationLog(currentRaw, legacyRaw) {
  const current = parseBloodLog(currentRaw);
  if (current.length) return current;
  return parseBloodLog(legacyRaw)
    .filter((item) => item.matched !== false)
    .map((item) => ({
      code: item.code || "",
      confirmedAt: item.confirmedAt || item.readAt || "",
      deviceId: item.deviceId || ""
    }));
}

function parseBloodLog(raw) {
  if (!String(raw || "").trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === "object") : [];
  } catch {
    return [];
  }
}

function renderBloodConfirmationLog() {
  const history = getBloodConfirmationLog();
  if (bloodConfirmationCount) bloodConfirmationCount.textContent = `確認 ${history.length}件`;
  if (bloodConfirmationRows) {
    bloodConfirmationRows.innerHTML = history.length
      ? history.slice().reverse().map((item) => `
        <div class="blood-confirmation-row">
          <span>${escapeHtml(formatVerificationDate(item.confirmedAt) || "日時不明")}</span>
          <strong>${escapeHtml(item.code || "番号不明")}</strong>
          <span class="blood-confirmation-result">確認済み</span>
        </div>
      `).join("")
      : '<p class="blood-confirmation-empty">確認ログはありません。</p>';
  }
  if (String(form.elements.namedItem("採血確認")?.value || "").trim() === "済" && bloodBarcodeError) {
    bloodBarcodeError.hidden = true;
  }
}

function showBloodBarcodeError(message) {
  if (!bloodBarcodeError) return;
  bloodBarcodeError.textContent = message;
  bloodBarcodeError.hidden = false;
}

async function assignReceptionNumberIfEmpty(data) {
  if (String(data["受付番号"] || "").trim()) return;
  const records = await getAll(STORE);
  const groupId = activeGroup?.id || "";
  const maximum = records.reduce((max, record) => {
    if ((record.scheduleGroupId || "") !== groupId) return max;
    const value = String(record.data?.["受付番号"] || "").trim();
    if (!/^\d+$/.test(value)) return max;
    return Math.max(max, Number(value));
  }, 0);
  const next = String(maximum + 1);
  data["受付番号"] = next;
  setProgrammaticFormChange(() => {
    form.elements.namedItem("受付番号").value = next;
  });
}

function focusPersonalNumberForNextPatient() {
  const input = form.elements.namedItem("個人番号");
  requestAnimationFrame(() => {
    input?.focus();
    input?.select();
  });
}

async function renderDiagnosisReference() {
  renderDiagnosisCardResults();
  const container = document.querySelector("#diagnosisReferenceContent");
  if (!container) return;
  const data = formToRecord();
  const examGroups = PROGRESS_GROUPS.filter((group) => group.target !== "診察").map((group) => {
    if (group.target === "採血") {
      const history = getBloodConfirmationLogFromData(data);
      const dates = [...new Set(history.map((item) => item.confirmedAt).filter(Boolean))]
        .map((value) => formatVerificationDate(value))
        .filter(Boolean);
      if (!data["採血確認"] && !dates.length) return "";
      return `<section><h4>${escapeHtml(group.label)}</h4><dl>
        ${data["採血確認"] ? `<div><dt>採血確認</dt><dd>${escapeHtml(data["採血確認"])}</dd></div>` : ""}
        ${dates.length ? `<div><dt>採血確認日時</dt><dd>${dates.map(escapeHtml).join("<br>")}</dd></div>` : ""}
      </dl></section>`;
    }
    const values = group.fields
      .filter((field) => data[field] !== false && String(data[field] || "").trim())
      .map((field) => `<div><dt>${escapeHtml(field)}</dt><dd>${escapeHtml(formatReferenceValue(data[field]))}</dd></div>`)
      .join("");
    return values ? `<section><h4>${escapeHtml(group.label)}</h4><dl>${values}</dl></section>` : "";
  }).join("");
  const code = data["個人番号"] || "";
  const response = await getOne(QUESTIONNAIRE_RESPONSES, questionnaireResponseId(code));
  const labels = questionnaireReferenceLabels();
  const questionnaireValues = Object.entries(response?.answers || {})
    .filter(([, value]) => Array.isArray(value) ? value.length : String(value || "").trim())
    .map(([key, value]) => `<div><dt>${escapeHtml(labels.get(key) || key)}</dt><dd>${escapeHtml(formatReferenceValue(value))}</dd></div>`)
    .join("");
  container.innerHTML = `
    <div class="diagnosis-reference-grid">
      <div><h3>検査結果</h3>${examGroups || '<p class="empty-reference">入力済みの検査結果はありません。</p>'}</div>
      <div><h3>問診結果</h3>${questionnaireValues ? `<dl class="questionnaire-reference-list">${questionnaireValues}</dl>` : '<p class="empty-reference">保存済みの問診結果はありません。</p>'}</div>
    </div>
  `;
}

function questionnaireReferenceLabels() {
  const labels = new Map();
  QUESTIONNAIRE_SECTIONS.forEach((section) => section.groups.forEach((group) => group.items.forEach((item) => {
    labels.set(item.id, item.label);
    if (["checkText", "multiCheckText", "selectText", "radioText"].includes(item.type)) {
      labels.set(`${item.id}_text`, `${item.label}（${item.textLabel || "補足"}）`);
    }
  })));
  return labels;
}

function formatReferenceValue(value) {
  return Array.isArray(value) ? value.join("、") : String(value ?? "");
}

function normalizeFastingHours() {
  const input = document.querySelector("#fastingHours");
  const value = input.value.trim();
  if (!value || value === "空腹") return;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 10) {
    input.value = "空腹";
  }
}


function hydrateGuidanceFromEntry(overwrite = false) {
  if (!guidanceFields.year) return;
  const data = formToRecord();
  setGuidanceValue(guidanceFields.year, String(activeGroupFiscalYear()), overwrite);
  setGuidanceValue(guidanceFields.sex, normalizeGuidanceSex(data["性別名称"]), overwrite);
  setGuidanceValue(guidanceFields.birthDate, data["生年月日"] || "", overwrite);
  setGuidanceValue(guidanceFields.examDate, activeGroupExamDateValue(), false);
  setGuidanceValue(guidanceFields.height, data["身長"] || "", overwrite);
  setGuidanceValue(guidanceFields.weight, data["体重"] || "", overwrite);
  setGuidanceValue(guidanceFields.waist, data["腹囲"] || "", overwrite);
  setGuidanceValue(guidanceFields.mealTime, mealTimeBucket(data["空腹時間（時）"], data["空腹時間（分）"]), overwrite);
}

function setGuidanceValue(field, value, overwrite) {
  if (!field || (!overwrite && field.value)) return;
  field.value = value;
}

function copyEntryToGuidance() {
  hydrateGuidanceFromEntry(true);
  updateGuidanceSelection();
  toast("入力画面の身体計測・生年月日を反映しました");
}

function clearGuidanceSelection() {
  Object.values(guidanceFields).forEach((field) => {
    if (!field) return;
    field.value = field.tagName === "SELECT" ? field.options[0]?.value || "" : "";
  });
  if (guidanceFields.year) guidanceFields.year.value = String(defaultFiscalYear());
  if (guidanceFields.examDate) guidanceFields.examDate.value = todayGuidanceDateValue();
  updateGuidanceSelection();
  guidanceFields.birthDate?.focus();
}

function updateGuidanceSelection() {
  if (!guidanceResult || !guidanceSummary || !guidanceChecks) return;
  if (guidanceFields.year && !guidanceFields.year.value) guidanceFields.year.value = String(defaultFiscalYear());
  const result = evaluateGuidanceSelection();
  renderGuidanceResult(guidanceResult, guidanceSummary, guidanceChecks, result);
  updateEntryGuidanceSelection();
}
function updateEntryGuidanceSelection() {
  if (!entryGuidanceResult || !entryGuidanceSummary || !entryGuidanceChecks) return;
  const result = evaluateGuidanceValues(getEntryGuidanceValues());
  renderGuidanceResult(entryGuidanceResult, entryGuidanceSummary, entryGuidanceChecks, result);
  if (entryGuidanceBadge) entryGuidanceBadge.hidden = !result.finalClass.includes("target");
}

function renderGuidanceResult(resultElement, summaryElement, checksElement, result) {
  resultElement.textContent = result.finalLabel;
  resultElement.className = result.finalClass;
  summaryElement.textContent = result.summary;
  checksElement.innerHTML = result.items.map((item) => `
    <div class="guidance-check ${item.status}">
      <span>${escapeHtml(item.label)}</span>
      <strong>${escapeHtml(item.text)}</strong>
      <small>${escapeHtml(item.detail)}</small>
    </div>
  `).join("");
}

function evaluateGuidanceSelection() {
  return evaluateGuidanceValues(getGuidanceFieldValues());
}

function getGuidanceFieldValues() {
  return {
    year: Number(guidanceFields.year?.value || activeGroupFiscalYear()),
    sex: guidanceFields.sex?.value || "男性",
    insurance: guidanceFields.insurance?.value || "",
    birthDate: guidanceFields.birthDate?.value || "",
    examDate: guidanceFields.examDate?.value || "",
    hba1c: guidanceFields.hba1c?.value || "",
    mealTime: guidanceFields.mealTime?.value || "",
    medication: guidanceFields.medication?.value || "",
    height: guidanceFields.height?.value || "",
    weight: guidanceFields.weight?.value || "",
    waist: guidanceFields.waist?.value || ""
  };
}

function getEntryGuidanceValues() {
  const data = formToRecord();
  return {
    year: activeGroupFiscalYear(),
    sex: normalizeGuidanceSex(data["性別名称"]),
    insurance: data["保健指導_保険"] || guidanceFields.insurance?.value || "はい",
    birthDate: data["生年月日"] || "",
    examDate: activeGroupExamDateValue(),
    hba1c: data["保健指導_HbA1c"] || guidanceFields.hba1c?.value || "あり",
    mealTime: mealTimeBucket(data["空腹時間（時）"], data["空腹時間（分）"]),
    medication: data["保健指導_内服"] || guidanceFields.medication?.value || "なし",
    height: data["身長"] || "",
    weight: data["体重"] || "",
    waist: data["腹囲"] || ""
  };
}

function evaluateGuidanceValues(values) {
  const year = Number(values.year || activeGroupFiscalYear());
  const sex = values.sex || "男性";
  const insurance = values.insurance || "";
  const birthDate = parseGuidanceDate(values.birthDate || "");
  const examDate = parseGuidanceDate(values.examDate || "");
  const hba1c = values.hba1c || "";
  const mealTime = values.mealTime || "";
  const medication = values.medication || "";
  const height = parseDecimal(values.height || "");
  const weight = parseDecimal(values.weight || "");
  const waist = parseDecimal(values.waist || "");
  const ageResult = evaluateGuidanceAge(birthDate, year, examDate);
  const bmi = height && weight ? weight / ((height / 100) ** 2) : null;
  const waistTarget = waist ? (sex === "男性" ? waist >= 85 : waist >= 90) : null;
  const bodyTarget = bmi == null && waistTarget == null ? null : (bmi != null && bmi >= 25) || waistTarget === true;
  const bodyText = [
    bmi == null ? "BMI 未入力" : `BMI ${bmi.toFixed(1)}`,
    waist ? `腹囲 ${waist}cm` : "腹囲 未入力"
  ].join(" / ");
  const deadlineText = ageResult.completionDeadline ? ` / 期限 ${formatJapaneseDate(ageResult.completionDeadline)}` : "";
  const ageText = ageResult.fiscalYearEndAge == null ? "未入力" : `年度末 ${ageResult.fiscalYearEndAge}歳 / 受診日 ${ageResult.examAge}歳${deadlineText}`;
  const items = [
    makeGuidanceItem("保険", insurance === "はい" ? true : insurance === "いいえ" ? false : null, insurance || "未入力", "協会・紙商・水産連合が『はい』なら対象"),
    makeGuidanceItem("年齢・保健指導期限", ageResult.included, ageText, ageResult.reason),
    makeGuidanceItem("HbA1c・食後時間", hba1c && mealTime ? !(hba1c === "なし" && mealTime === "3.5時間以内") : null, hba1c && mealTime ? `${hba1c} / ${mealTime}` : "未入力", "HbA1cなし、3.5時間以内は対象外"),
    makeGuidanceItem("内服", medication ? medication === "なし" : null, medication || "未入力", "血圧・血糖・脂質の内服ありは対象外"),
    makeGuidanceItem("BMI・腹囲", bodyTarget, bodyText, "BMI 25以上、または腹囲が男性85cm以上・女性90cm以上なら対象")
  ];
  const hasMissing = items.some((item) => item.status === "pending");
  const hasExcluded = items.some((item) => item.status === "excluded");
  if (hasExcluded) return { finalLabel: "指導対象外", finalClass: "excluded", summary: "対象外条件があります", items };
  if (hasMissing) return { finalLabel: "--", finalClass: "pending", summary: "未入力の条件があります", items };
  const deadlineLabel = ageResult.examAge === 74 && ageResult.completionDeadline ? `（${formatJapaneseDate(ageResult.completionDeadline)}までに保健指導完了する場合）` : "";
  return { finalLabel: `保健指導あり${deadlineLabel}`, finalClass: deadlineLabel ? "target deadline" : "target", summary: "すべての条件を満たしています", items };
}
function makeGuidanceItem(label, included, text, detail) {
  if (included == null) return { label, status: "pending", text, detail };
  return { label, status: included ? "target" : "excluded", text: included ? `対象: ${text}` : `対象外: ${text}`, detail };
}

function parseDecimal(value) {
  const normalized = String(value || "").replace(/[０-９．]/g, (char) => char === "．" ? "." : String(char.charCodeAt(0) - 0xFF10));
  const numeric = Number(normalized);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

function parseGuidanceDate(value) {
  const normalized = String(value || "").trim().replace(/[年月]/g, "/").replace(/日/g, "").replace(/-/g, "/");
  const match = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const valid = date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]);
  return valid ? date : null;
}

function todayGuidanceDateValue() {
  const today = new Date();
  return `${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`;
}

function defaultFiscalYear() {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

function fiscalYearForDate(date) {
  return date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
}

function activeGroupFiscalYear() {
  const scheduledDate = parseGuidanceDate(activeGroup?.scheduledDate || "");
  return scheduledDate ? fiscalYearForDate(scheduledDate) : defaultFiscalYear();
}

function activeGroupExamDateValue() {
  return parseGuidanceDate(activeGroup?.scheduledDate || "") ? activeGroup.scheduledDate : todayGuidanceDateValue();
}

function normalizeGuidanceSex(value) {
  return String(value || "").includes("女") ? "女性" : "男性";
}

function mealTimeBucket(hoursValue, minutesValue) {
  if (String(hoursValue || "") === "空腹") return "3.5時間超";
  const hours = Number(hoursValue || 0);
  const minutes = Number(minutesValue || 0);
  if (!Number.isFinite(hours) && !Number.isFinite(minutes)) return "";
  const total = (Number.isFinite(hours) ? hours : 0) + (Number.isFinite(minutes) ? minutes : 0) / 60;
  if (!total) return "";
  return total <= 3.5 ? "3.5時間以内" : "3.5時間超";
}

function handleQuestionnaireDependencyChange(event) {
  updateSmokingAmountFromEvent(event);
  if (event.target?.name === "問診_女性_月経状況") {
    applyMenopausePregnancyRule();
  }
}

async function updateQuestionnaireSexRules() {
  if (!questionnaireForm) return;
  const sex = await getCurrentPatientSex();
  const femaleGroup = getFemaleQuestionnaireGroup();
  if (!femaleGroup) return;
  if (isMaleSex(sex)) {
    clearFemaleQuestionnaireAnswers();
    femaleGroup.hidden = true;
    return;
  }
  femaleGroup.hidden = false;
  applyMenopausePregnancyRule();
}

async function getCurrentPatientSex() {
  const header = getPatientHeaderData();
  if (header["性別名称"]) return header["性別名称"];
  const code = header["個人番号"] || form.elements.namedItem("個人番号")?.value || "";
  const planned = await getPlannedPatient(code);
  return planned?.["性別名称"] || "";
}

function isMaleSex(sex) {
  const normalized = String(sex || "").trim().toLowerCase();
  return normalized.includes("男") || normalized === "m" || normalized === "male";
}

function isFemaleSex(sex) {
  const normalized = String(sex || "").trim().toLowerCase();
  return normalized.includes("女") || normalized === "f" || normalized === "female";
}

function getFemaleQuestionnaireGroup() {
  return questionnaireForm?.querySelector('[data-questionnaire-group-title="女性の方へ"]');
}

function clearFemaleQuestionnaireAnswers() {
  getFemaleQuestionnaireFields().forEach((field) => {
    if (field.type === "checkbox" || field.type === "radio") {
      field.checked = false;
    } else {
      field.value = "";
    }
    field.disabled = false;
  });
}

function getFemaleQuestionnaireFields() {
  return Array.from(getFemaleQuestionnaireGroup()?.querySelectorAll("input[name], select[name], textarea[name]") || []);
}

function applyMenopausePregnancyRule() {
  const menstrual = questionnaireForm?.querySelector('[name="問診_女性_月経状況"]');
  const pregnancy = questionnaireForm?.querySelector('[name="問診_女性_妊娠可能性"]');
  const pregnancyText = questionnaireForm?.querySelector('[name="問診_女性_妊娠可能性_text"]');
  if (!menstrual || !pregnancy) return;
  const isMenopause = menstrual.value === "閉経した";
  if (isMenopause) {
    pregnancy.value = "可能性なし";
    if (pregnancyText) pregnancyText.value = "";
  }
  Array.from(pregnancy.options || []).forEach((option) => {
    option.disabled = isMenopause && option.value !== "" && option.value !== "可能性なし";
  });
  pregnancy.disabled = false;
  if (pregnancyText) pregnancyText.disabled = isMenopause;
}

function sanitizeQuestionnaireAnswersForSex(answers, sex) {
  const sanitized = { ...answers };
  if (isMaleSex(sex)) {
    Object.keys(sanitized).forEach((key) => {
      if (key.startsWith("問診_女性_")) delete sanitized[key];
    });
  }
  if (sanitized["問診_女性_月経状況"] === "閉経した") {
    sanitized["問診_女性_妊娠可能性"] = "可能性なし";
    delete sanitized["問診_女性_妊娠可能性_text"];
  }
  return sanitized;
}
async function saveCurrentRecord() {
  if (document.body.dataset.view === "questionnaire") {
    await saveQuestionnaireRecord();
    return;
  }
  normalizeFastingHours();
  const data = formToRecord();
  if (showExamValueError(validateExamValues(data))) return;
  await saveRecordData(data);
}

async function saveQuestionnaireRecord(options = {}) {
  const header = getPatientHeaderData();
  const planned = await getPlannedPatient(header["個人番号"]);
  if (planned && !patientIdentityEditable) {
    ["氏名", "カナ氏名", "性別名称", "生年月日"].forEach((key) => {
      if (!header[key]) header[key] = planned[key] || "";
    });
  }
  if (!header["受付番号"] && !header["個人番号"]) {
    toast("受付番号または個人番号を入力してください。", true);
    return false;
  }
  const sex = header["性別名称"] || await getCurrentPatientSex();
  const answers = sanitizeQuestionnaireAnswersForSex(questionnaireToRecord(), sex);
  const validation = validateQuestionnaire(answers, sex);
  if (validation) {
    showQuestionnaireError(validation);
    return false;
  }
  if (!Object.values(answers).some((value) => String(value || "").trim())) {
    toast("問診票・質問票の入力がありません。", true);
    return false;
  }
  const now = new Date().toISOString();
  const id = questionnaireResponseId(header["個人番号"]);
  const existing = await getOne(QUESTIONNAIRE_RESPONSES, id);
  const response = {
    id,
    entityType: "questionnaire_response",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    syncState: "pending",
    lastSyncError: "",
    tenantId: "local",
    scheduleGroupId: activeGroup?.id || existing?.scheduleGroupId || "",
    scheduleGroupName: activeGroup?.name || existing?.scheduleGroupName || "",
    patientCode: header["個人番号"] || existing?.patientCode || "",
    patientKey: `${activeGroup?.id || "nogroup"}::${header["個人番号"] || ""}`,
    data: header,
    answers
  };
  await put(QUESTIONNAIRE_RESPONSES, response);
  isDirty = false;
  personalValueBeforeEdit = header["個人番号"] || "";
  if (navigator.onLine) await syncPending();
  applyQuestionnaireAnswers(answers);
  await updateQuestionnaireSexRules();
  clearQuestionnaireErrors();
  if (!options.silent) toast("保存しました");
  return true;
}

function questionnaireResponseId(patientCode) {
  return `${activeGroup?.id || "nogroup"}::${patientCode || "no-code"}::questionnaire`;
}

function getPatientHeaderData() {
  const data = pickHeaderData(formToRecord());
  return data;
}

function questionnaireToRecord() {
  const data = {};
  getQuestionnaireFields().forEach((field) => {
    if (!field.name) return;
    if (field.type === "checkbox") {
      const sameNameCount = questionnaireForm.querySelectorAll(`input[type="checkbox"][name="${cssEscape(field.name)}"]`).length;
      if (sameNameCount > 1) {
        if (!Array.isArray(data[field.name])) data[field.name] = [];
        if (field.checked) data[field.name].push(field.value);
      } else {
        data[field.name] = field.checked ? field.value : "";
      }
      return;
    }
    if (field.type === "radio") {
      if (field.checked) data[field.name] = field.value;
      else if (!(field.name in data)) data[field.name] = "";
      return;
    }
    data[field.name] = field.value.trim();
  });
  return data;
}

function getQuestionnaireFields() {
  return Array.from(questionnaireForm?.querySelectorAll("input[name], select[name], textarea[name]") || []);
}

function validateQuestionnaire(answers, sex = "") {
  const linkedChecks = [
    {
      disease: "問診_病気_高血圧",
      required: "治療中（服薬あり）",
      question: "特定_01_血圧薬",
      message: "高血圧で「治療中（服薬あり）」が選択されています。服薬・既往歴の「血圧を下げる薬」は「はい」を選択してください。"
    },
    {
      disease: "問診_病気_糖尿病",
      required: "治療中（服薬あり）",
      question: "特定_02_血糖薬",
      message: "糖尿病で「治療中（服薬あり）」が選択されています。服薬・既往歴の「血糖を下げる薬又はインスリン注射」は「はい」を選択してください。"
    },
    {
      disease: "問診_病気_高脂血症・脂質異常症",
      required: "治療中（服薬あり）",
      question: "特定_03_脂質薬",
      message: "高脂血症・脂質異常症で「治療中（服薬あり）」が選択されています。服薬・既往歴の「コレステロールや中性脂肪を下げる薬」は「はい」を選択してください。"
    }
  ];
  for (const check of linkedChecks) {
    if (answerIncludes(answers, check.disease, check.required) && answers[check.question] !== "はい") {
      return { field: check.question, message: check.message };
    }
  }
  if (answerHasAny(answers, "問診_病気_貧血") && answers["特定_07_貧血"] !== "はい") {
    return {
      field: "特定_07_貧血",
      message: "病気についての「貧血」に入力があります。服薬・既往歴の「医師から、貧血といわれたことがありますか」は「はい」を選択してください。"
    };
  }
  if (isFemaleSex(sex)) {
    if (!answers["問診_女性_月経状況"]) {
      return {
        field: "問診_女性_月経状況",
        message: "女性の場合、「月経の状況」を選択してください。"
      };
    }
    if (!answers["問診_女性_妊娠可能性"]) {
      return {
        field: "問診_女性_妊娠可能性",
        message: "女性の場合、「妊娠の可能性」を選択してください。"
      };
    }
  }
  if (answers["問診_女性_月経状況"] === "閉経した" && answers["問診_女性_妊娠可能性"] !== "可能性なし") {
    return {
      field: "問診_女性_妊娠可能性",
      message: "「閉経した」を選択した場合、妊娠の可能性は「可能性なし」にしてください。"
    };
  }
  const frequency = answers["特定_18_飲酒頻度"] || "";
  const amount = answers["特定_19_飲酒量"] || "";
  const noAlcoholFrequency = ["やめた", "飲まない", "飲まない（飲めない）"].includes(frequency);
  if (!frequency && amount) {
    return {
      field: "特定_19_飲酒量",
      message: "飲酒頻度が未入力の場合、飲酒量は入力しないでください。"
    };
  }
  if (noAlcoholFrequency && amount && amount !== "1合未満") {
    return {
      field: "特定_19_飲酒量",
      message: "お酒を「やめた」または「飲まない」とした場合、飲酒量は空欄または1合未満にしてください。"
    };
  }
  return "";
}

function answerIncludes(answers, key, value) {
  const answer = answers[key];
  return Array.isArray(answer) ? answer.includes(value) : answer === value;
}

function answerHasAny(answers, key) {
  const answer = answers[key];
  return Array.isArray(answer) ? answer.length > 0 : Boolean(String(answer || "").trim());
}

function showQuestionnaireError(error) {
  clearQuestionnaireErrors();
  const message = typeof error === "string" ? error : error.message;
  const fieldName = typeof error === "string" ? "" : error.field;
  toast(message, true);
  if (!fieldName) return;
  const field = questionnaireForm?.querySelector(`[name="${cssEscape(fieldName)}"]`);
  const row = field?.closest(".question-row");
  if (!row) return;
  row.classList.add("has-error");
  row.scrollIntoView({ behavior: "smooth", block: "center" });
}

function clearQuestionnaireErrors() {
  questionnaireForm?.querySelectorAll(".question-row.has-error").forEach((row) => {
    row.classList.remove("has-error");
  });
}

async function loadQuestionnaireForCurrentPatient(options = {}) {
  if (!questionnaireForm) return;
  const code = form.elements.namedItem("個人番号")?.value || "";
  const dirtyAtStart = isDirty || hasQuestionnaireInput();
  const response = await getOne(QUESTIONNAIRE_RESPONSES, questionnaireResponseId(code));
  if (!options.force && (dirtyAtStart || isDirty || hasQuestionnaireInput())) return;
  applyQuestionnaireAnswers(response?.answers || {});
  await updateQuestionnaireSexRules();
  isDirty = false;
}

function applyQuestionnaireAnswers(answers) {
  setProgrammaticFormChange(() => {
    clearQuestionnaireForm();
    for (const [key, value] of Object.entries(answers)) {
      const fields = getQuestionnaireFields().filter((field) => field.name === key);
      fields.forEach((field) => {
        if (field.type === "checkbox" || field.type === "radio") {
          field.checked = Array.isArray(value)
            ? value.includes(field.value) || (field.name === "問診_同意" && value.includes("該当") && field.value === "同意する")
            : field.value === value || (field.name === "問診_同意" && value === "該当" && field.value === "同意する");
        } else {
          field.value = value;
        }
      });
    }
    applyMenopausePregnancyRule();
    updateAllSmokingAmountRows();
  });
}

function clearQuestionnaireForm() {
  getQuestionnaireFields().forEach((field) => {
    if (field.type === "checkbox" || field.type === "radio") {
      field.checked = false;
    } else {
      field.value = "";
    }
  });
  applyMenopausePregnancyRule();
  updateAllSmokingAmountRows();
}

async function saveRecordData(data, options = {}) {
  const planned = await getPlannedPatient(data["個人番号"]);
  if (planned && !patientIdentityEditable) {
    ["氏名", "カナ氏名", "性別名称", "生年月日"].forEach((key) => {
      if (!data[key]) data[key] = planned[key] || "";
    });
  }
  const validation = validateRecord(data);
  if (validation) {
    toast(validation, true);
    return false;
  }
  const now = new Date().toISOString();
  const existing = editingId ? await getOne(STORE, editingId) : await findRecordByPatient(data["個人番号"]);
  const recordId = existing?.id || stableRecordId(activeGroup?.id || "", data["個人番号"] || "") || crypto.randomUUID();
  const headerData = pickHeaderData(data);
  const record = {
    id: recordId,
    entityType: "record_header",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    syncState: "pending",
    lastSyncError: "",
    scheduleGroupId: activeGroup?.id || existing?.scheduleGroupId || "",
    scheduleGroupName: activeGroup?.name || existing?.scheduleGroupName || "",
    patientCode: data["個人番号"] || existing?.patientCode || "",
    patientKey: `${activeGroup?.id || existing?.scheduleGroupId || "nogroup"}::${data["個人番号"] || existing?.patientCode || ""}`,
    data: headerData
  };
  await put(STORE, record);
  await saveGroupValues(record, data, now, options);
  await saveProgressSummary(record, data, now);
  editingId = record.id;
  isDirty = false;
  personalValueBeforeEdit = data["個人番号"] || "";
  setPatientIdentityEditable(false);
  await refreshRows();
  if (navigator.onLine) await syncPending();
  if (!options.silent) toast("ローカルに保存しました");
  return true;
}

function pickHeaderData(data) {
  const keys = ["受付番号", "個人番号", "氏名", "カナ氏名", "性別名称", "生年月日", "保健指導_保険", "保健指導_HbA1c", "保健指導_内服", "メモ"];
  return Object.fromEntries(keys.map((key) => [key, data[key] || ""]));
}

async function findRecordByPatient(patientCode) {
  const key = String(patientCode || "").trim();
  if (!key) return null;
  const records = await getAll(STORE);
  return records.find((record) => {
    const sameGroup = activeGroup ? record.scheduleGroupId === activeGroup.id : true;
    const code = record.patientCode || record.data?.["個人番号"] || "";
    return sameGroup && code === key;
  }) || null;
}

async function saveGroupValues(record, data, now, options = {}) {
  const existingValues = await getGroupValuesForRecord(record);
  const existingByGroup = new Map(existingValues.map((item) => [item.groupKey, item]));
  const groups = options.groupTarget
    ? PROGRESS_GROUPS.filter((group) => group.target === options.groupTarget)
    : PROGRESS_GROUPS;
  for (const group of groups) {
    const values = pickFields(data, group.fields);
    const hasValue = Object.values(values).some((value) => value !== false && String(value || "").trim());
    const existing = existingByGroup.get(group.target);
    if (!hasValue && !existing) continue;
    const patientKey = recordPatientKey(record);
    const item = {
      id: stableGroupValueId(patientKey, group.target),
      entityType: "exam_group_value",
      recordId: record.id,
      tenantId: "local",
      scheduleGroupId: record.scheduleGroupId || "",
      scheduleGroupName: record.scheduleGroupName || "",
      patientCode: record.patientCode || data["個人番号"] || "",
      patientKey: `${record.scheduleGroupId || "nogroup"}::${record.patientCode || data["個人番号"] || ""}`,
      groupKey: group.target,
      groupLabel: group.label,
      values,
      version: (existing?.version || 0) + 1,
      updatedAt: now,
      syncState: "pending"
    };
    if (options.verificationStatus) {
      item.verificationStatus = options.verificationStatus;
      item.verificationUpdatedAt = now;
      item.registeredAt = options.verificationStatus === "draft" ? now : existing?.registeredAt || now;
      item.confirmedAt = options.verificationStatus === "confirmed" ? now : "";
    } else if (existing) {
      ["verificationStatus", "verificationUpdatedAt", "registeredAt", "confirmedAt"].forEach((field) => {
        if (Object.prototype.hasOwnProperty.call(existing, field)) item[field] = existing[field];
      });
    }
    await put(EXAM_GROUP_VALUES, item);
  }
}

async function saveProgressSummary(record, data, now) {
  const progress = {};
  for (const group of PROGRESS_GROUPS) {
    const completed = group.target === "採血"
      ? data["採血確認"] === "済"
      : group.fields.some((field) => data[field] !== false && String(data[field] || "").trim());
    progress[group.target] = completed ? "済" : "未";
  }
  await put(PROGRESS_SUMMARIES, {
    id: `progress::${recordPatientKey(record)}`,
    entityType: "progress_summary",
    recordId: record.id,
    tenantId: "local",
    scheduleGroupId: record.scheduleGroupId || "",
    scheduleGroupName: record.scheduleGroupName || "",
    patientCode: record.patientCode || data["個人番号"] || "",
    progress,
    updatedAt: now,
    syncState: "pending"
  });
}

function pickFields(data, fields) {
  return Object.fromEntries(fields.map((field) => [field, data[field] ?? ""]));
}

function stableRecordId(scheduleGroupId, patientCode) {
  const code = String(patientCode || "").trim();
  if (!code) return "";
  return `record::${scheduleGroupId || "nogroup"}::${code}`;
}

function recordPatientKey(record) {
  return record.patientKey || `${record.scheduleGroupId || "nogroup"}::${record.patientCode || record.data?.["個人番号"] || ""}`;
}

function stableGroupValueId(patientKey, groupKey) {
  return `exam::${patientKey || "nogroup::no-code"}::${groupKey}`;
}

async function getGroupValuesForRecord(record) {
  const patientKey = typeof record === "string" ? "" : recordPatientKey(record);
  const recordId = typeof record === "string" ? record : record.id;
  return (await getAll(EXAM_GROUP_VALUES)).filter((item) => {
    const itemPatientKey = item.patientKey || `${item.scheduleGroupId || "nogroup"}::${item.patientCode || ""}`;
    return patientKey ? itemPatientKey === patientKey : item.recordId === recordId;
  });
}

async function assembleRecordData(record) {
  const groupValues = await getGroupValuesForRecord(record);
  const data = groupValues.reduce((data, group) => ({ ...data, ...group.values }), { ...(record.data || {}) });
  const code = String(record.patientCode || data["個人番号"] || "").trim();
  const identityFields = ["氏名", "カナ氏名", "性別名称", "生年月日"];
  if (!code || (data["個人番号"] && String(data["個人番号"]).trim() !== code)) return data;
  data["個人番号"] = code;
  if (record.scheduleGroupId && identityFields.some((field) => !String(data[field] ?? "").trim())) {
    const patient = await getOne(SCHEDULE_PATIENTS, `${record.scheduleGroupId}::${code}`);
    if (patient) {
      for (const field of identityFields) {
        if (!String(data[field] ?? "").trim()) data[field] = patient[field] || "";
      }
    }
  }
  return data;
}

function formToRecord() {
  const data = {};
  Array.from(form.elements).forEach((field) => {
    if (!field.name) return;
    if (field.type === "checkbox") {
      if (["塵肺", "アスベスト"].includes(field.name)) {
        data[field.name] = field.checked ? field.value : false;
      } else if (field.checked) {
        data[field.name] = field.value;
      }
      return;
    }
    data[field.name] = field.value.trim();
  });
  return data;
}

function validateRecord(data) {
  if (!data["受付番号"] && !data["個人番号"]) return "受付番号または個人番号を入力してください。";
  if (data["便区分"] && !["1回", "2回"].includes(data["便区分"])) return "便区分は 1回 または 2回 です。";
  const fasting = data["空腹時間（時）"];
  if (fasting && fasting !== "空腹" && !Number.isFinite(Number(fasting))) return "空腹時間（時）は数値または空腹です。";
  for (const { name, options } of URINE_TESTS) {
    if (data[name] && !options.includes(data[name])) return `${name} の選択値を確認してください。`;
  }
  for (const field of FINDING_FIELDS) {
    if (data[field] && !FINDING_OPTIONS.includes(data[field])) return `${field} は 放置可・要観察・要受診 から選択してください。`;
  }
  return "";
}

function resetForm() {
  editingId = null;
  clearEntryRecordForm();
  isDirty = false;
  entryGroupDirty = false;
  personalValueBeforeEdit = "";
  setPatientIdentityEditable(false);
  updatePatientSummary();
  toast("新規入力に切り替えました");
}

async function startNewWalkInRecord() {
  editingId = null;
  clearEntryRecordForm();
  setProgrammaticFormChange(() => clearQuestionnaireForm());
  setPatientIdentityEditable(true);
  isDirty = false;
  entryGroupDirty = false;
  personalValueBeforeEdit = "";
  await updatePatientSummary();
  await switchView("entry");
  form.elements.namedItem("個人番号")?.focus();
  toast("飛び入り受診者の新規入力を開始しました。個人番号と氏名を入力してください。");
}

function clearEntryRecordForm() {
  setProgrammaticFormChange(() => {
    form.reset();
    Array.from(form.elements).forEach((field) => {
      if (!field.name) return;
      if (field.type === "checkbox" || field.type === "radio") {
        field.checked = false;
      } else {
        field.value = "";
      }
    });
    if (bloodTubeBarcode) bloodTubeBarcode.value = "";
  });
  if (patientAgeDisplay) patientAgeDisplay.value = "";
  if (bloodBarcodeError) {
    bloodBarcodeError.hidden = true;
    bloodBarcodeError.textContent = "";
  }
  const diagnosisReference = document.querySelector("#diagnosisReferenceContent");
  if (diagnosisReference) diagnosisReference.innerHTML = "";
  const verificationPanel = document.querySelector("#entryVerificationActions");
  if (verificationPanel) verificationPanel.hidden = true;
  updateEntryBmi();
  updateEntryGuidanceSelection();
}

async function handlePersonalNumberKeydown(event) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  await personalChangeQueue;
  await handlePersonalNumberChange(event);
  if (activeEntryGroup === "採血") {
    await updateEntryVerificationUi();
    scheduleBloodPatientRefresh();
  }
}

function handlePersonalNumberInput(event) {
  updatePatientSummary();
  if (activeEntryGroup !== "採血") return;
  const nextCode = String(event.target.value || "").trim();
  if (nextCode === personalValueBeforeEdit) return;
  setProgrammaticFormChange(() => {
    form.elements.namedItem("採血確認").value = "";
    form.elements.namedItem("採血確認ログ").value = "";
    form.elements.namedItem("採血管バーコード履歴").value = "";
  });
  renderBloodConfirmationLog();
}

function queuePersonalNumberChange(event) {
  personalChangeQueue = personalChangeQueue
    .then(() => handlePersonalNumberChange(event))
    .catch(() => {
      toast("個人番号の読込に失敗しました。もう一度読み取ってください。", true);
    })
    .finally(() => {
      if (activeEntryGroup === "採血") scheduleBloodPatientRefresh();
    });
}

function scheduleBloodPatientRefresh() {
  requestAnimationFrame(() => {
    renderBloodConfirmationLog();
    bloodTubeBarcode?.focus();
  });
}

async function handlePersonalNumberChange(event) {
  event.stopPropagation();
  if (activeEntryGroup === "採血") await bloodScanQueue;
  const input = event.target;
  const newValue = input.value.trim();
  const oldValue = personalValueBeforeEdit;
  if (oldValue === newValue) {
    if (activeEntryGroup === "採血" && newValue && !String(form.elements.namedItem("採血確認")?.value || "").trim()) {
      await loadEntryForPersonalNumber(newValue);
    }
    await updatePatientSummary();
    return;
  }
  if (document.body.dataset.view === "questionnaire") {
    personalValueBeforeEdit = newValue;
    await updatePatientSummary();
    if (!isDirty && !hasQuestionnaireInput()) await loadQuestionnaireForCurrentPatient();
    return;
  }
  if (!oldValue && hasCurrentInput()) {
    personalValueBeforeEdit = newValue;
    await updatePatientSummary();
    return;
  }
  if (!isDirty || !hasCurrentInput()) {
    await loadEntryForPersonalNumber(newValue);
    return;
  }
  const shouldSave = window.confirm("移動する前に保存しますか？\n\nOK: 保存して移動\nキャンセル: 保存せずに移動");
  const currentData = formToRecord();
  currentData["個人番号"] = oldValue;
  if (shouldSave) {
    setProgrammaticFormChange(() => {
      input.value = oldValue;
    });
    const saved = entryGroupDirty && isVerifiableEntryGroup(activeEntryGroup)
      ? await registerActiveEntryGroup({ silent: true })
      : await saveRecordData(currentData, { silent: true });
    if (!saved) {
      setProgrammaticFormChange(() => {
        input.value = oldValue;
      });
      personalValueBeforeEdit = oldValue;
      await updatePatientSummary();
      return;
    }
  }
  await loadEntryForPersonalNumber(newValue);
  toast(shouldSave ? "保存して次の個人番号へ移動しました" : "保存せずに次の個人番号へ移動しました");
}

async function saveManualReceptionNumber() {
  const code = String(form.elements.namedItem("個人番号")?.value || "").trim();
  if (!code) return;
  const record = await getCurrentRecord();
  if (!record) return;
  const now = new Date().toISOString();
  const receptionNumber = String(form.elements.namedItem("受付番号")?.value || "").trim();
  await put(STORE, {
    ...record,
    updatedAt: now,
    syncState: "pending",
    lastSyncError: "",
    data: { ...(record.data || {}), "受付番号": receptionNumber }
  });
  await refreshRows();
  if (navigator.onLine) await syncPending();
}

function hasExamInput() {
  return Array.from(form.elements).some((field) => {
    if (!field.name || ["受付番号", "個人番号"].includes(field.name)) return false;
    if (field.type === "checkbox") return field.checked;
    return String(field.value || "").trim() !== "";
  });
}

function hasQuestionnaireInput() {
  return getQuestionnaireFields().some((field) => {
    if (!field.name) return false;
    if (field.type === "checkbox" || field.type === "radio") return field.checked;
    return String(field.value || "").trim() !== "";
  });
}

function hasCurrentInput() {
  return document.body.dataset.view === "questionnaire" ? hasQuestionnaireInput() : hasExamInput();
}

function clearFormForPersonalNumber(personalNumber) {
  clearEntryRecordForm();
  setProgrammaticFormChange(() => {
    form.elements.namedItem("個人番号").value = personalNumber;
  });
}


async function loadEntryForPersonalNumber(personalNumber) {
  const code = String(personalNumber || "").trim();
  const record = await findRecordByPatient(code);
  if (record) {
    const data = await assembleRecordData(record);
    applyEntryRecordToForm(data);
    editingId = record.id;
    personalValueBeforeEdit = data["個人番号"] || code;
    setPatientIdentityEditable(false);
  } else {
    const patient = await getPlannedPatient(code);
    const data = patient ? plannedToData(patient) : { "個人番号": code };
    clearFormForPersonalNumber(code);
    applyEntryRecordToForm(data, { reset: false });
    editingId = null;
    personalValueBeforeEdit = code;
    setPatientIdentityEditable(false);
  }
  resetQuestionnaireForm();
  isDirty = false;
  entryGroupDirty = false;
  renderBloodConfirmationLog();
  await updatePatientSummary();
  updateEntryGuidanceSelection();
  await updateEntryMenuStatuses();
  if (activeEntryGroup) await updateEntryVerificationUi();
}

function applyEntryRecordToForm(data, options = {}) {
  if (!data) return;
  if (!data["胸部X線_自由入力"] && data["X線_自由入力"]) {
    data["胸部X線_自由入力"] = data["X線_自由入力"];
  }
  setProgrammaticFormChange(() => {
    if (options.reset !== false) form.reset();
    for (const [key, value] of Object.entries(data)) {
      const fields = Array.from(form.elements).filter((field) => field.name === key);
      fields.forEach((field) => {
        if (field.type === "checkbox") {
          field.checked = field.value === value;
        } else {
          field.value = value;
        }
      });
    }
  });
  renderBloodConfirmationLog();
  updateEntryBmi();
  updateEntryGuidanceSelection();
}

function resetQuestionnaireForm() {
  setProgrammaticFormChange(() => clearQuestionnaireForm());
}

async function confirmSaveBeforeLeaving() {
  if (document.body.dataset.view === "mobile" && mobileDirtyGroups.size) {
    const discard = window.confirm("スマホ入力に未確定の検査値があります。\n入力を破棄して移動しますか？");
    if (!discard) return false;
    mobileDirtyGroups.clear();
    hydrateMobileExamFields();
    return true;
  }
  if (!isDirty || !hasCurrentInput()) return true;
  const shouldSave = window.confirm("未保存の入力があります。移動する前に保存しますか？\n\nOK: 保存\nキャンセル: 保存せずに移動");
  if (!shouldSave) {
    discardCurrentUnsavedInput();
    return true;
  }
  if (document.body.dataset.view === "questionnaire") return await saveQuestionnaireRecord({ silent: true });
  if (entryGroupDirty && isVerifiableEntryGroup(activeEntryGroup)) {
    return await registerActiveEntryGroup({ silent: true });
  }
  return await saveRecordData(formToRecord(), { silent: true });
}

function discardCurrentUnsavedInput() {
  if (document.body.dataset.view === "questionnaire") {
    resetQuestionnaireForm();
  } else {
    clearEntryFormKeepingPatient();
  }
  isDirty = false;
  entryGroupDirty = false;
}

function clearEntryFormKeepingPatient() {
  const patientFields = new Set(["受付番号", "個人番号", "氏名", "カナ氏名", "性別名称", "生年月日"]);
  setProgrammaticFormChange(() => {
    Array.from(form.elements).forEach((field) => {
      if (!field.name || patientFields.has(field.name)) return;
      if (field.type === "checkbox" || field.type === "radio") {
        field.checked = false;
      } else {
        field.value = "";
      }
    });
  });
  updateEntryGuidanceSelection();
}

function setProgrammaticFormChange(callback) {
  isProgrammaticChange = true;
  try {
    callback();
  } finally {
    isProgrammaticChange = false;
  }
}

async function getActiveRows() {
  const records = await getAll(STORE);
  if (!activeGroup) {
    const sorted = records
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return await Promise.all(sorted.map(async (record) => ({ record, patient: null, data: await assembleRecordData(record) })));
  }
  const patients = (await getAll(SCHEDULE_PATIENTS))
    .filter((patient) => patient.groupId === activeGroup.id)
    .sort((a, b) => String(a["受診者コード"]).localeCompare(String(b["受診者コード"])));
  const groupRecords = records.filter((record) => record.scheduleGroupId === activeGroup.id);
  const hydrated = await Promise.all(groupRecords.map(async (record) => ({ record, data: await assembleRecordData(record) })));
  const byCode = new Map(hydrated.map((item) => [item.record.patientCode || item.data["個人番号"], item]));
  const plannedRows = patients.map((patient) => {
    const item = byCode.get(patient["受診者コード"]) || null;
    return { patient, record: item?.record || null, data: item?.data || plannedToData(patient) };
  });
  const plannedCodes = new Set(patients.map((patient) => patient["受診者コード"]));
  const walkInRows = hydrated
    .filter((item) => !plannedCodes.has(item.record.patientCode || item.data["個人番号"]))
    .sort((a, b) => String(b.record.updatedAt || "").localeCompare(String(a.record.updatedAt || "")))
    .map((item) => ({ patient: null, record: item.record, data: item.data }));
  return [...plannedRows, ...walkInRows];
}

function plannedToData(patient) {
  return {
    "受付番号": "",
    "個人番号": patient["受診者コード"] || "",
    "氏名": patient["氏名"] || "",
    "カナ氏名": patient["カナ氏名"] || "",
    "性別名称": patient["性別名称"] || "",
    "生年月日": patient["生年月日"] || ""
  };
}

let recordRefreshGeneration = 0;

async function refreshRows() {
  const generation = ++recordRefreshGeneration;
  const term = searchRecords?.value?.trim().toLowerCase() || "";
  const rows = (await getActiveRows()).filter(({ data }) => {
    const text = JSON.stringify(data).toLowerCase();
    return !term || text.includes(term);
  });
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const groupValues = row.record ? await getGroupValuesForRecord(row.record) : [];
    const groupValuesByKey = new Map(groupValues.map((item) => [item.groupKey, item]));
    const tr = document.createElement("tr");
    tr.dataset.rowKey = row.data["個人番号"] || row.record?.id || "";
    const progressCells = PROGRESS_GROUPS.map((group) => {
      const done = group.fields.some((field) => String(row.data?.[field] || "").trim());
      const verification = done ? groupVerificationState(groupValuesByKey.get(group.target)) : "empty";
      const label = verification === "confirmed" ? (group.target === "採血" ? "済" : "確定") : verification === "draft" ? "仮" : "未";
      return `<td><button class="progress-mark ${verification}" data-record="${row.record?.id || ""}" data-code="${escapeAttribute(row.data["個人番号"] || "")}" data-group="${escapeAttribute(group.target)}" type="button">${label}</button></td>`;
    }).join("");
    tr.innerHTML = `
      <td><button class="link-cell" data-open-record="${row.record?.id || ""}" data-code="${escapeAttribute(row.data["個人番号"] || "")}" type="button">${escapeHtml(row.data["受付番号"] || "")}</button></td>
      <td><button class="link-cell" data-open-record="${row.record?.id || ""}" data-code="${escapeAttribute(row.data["個人番号"] || "")}" type="button">${escapeHtml(row.data["個人番号"] || row.data["個人No"] || "")}</button></td>
      <td><button class="link-cell name-link-cell" data-open-record="${row.record?.id || ""}" data-code="${escapeAttribute(row.data["個人番号"] || "")}" type="button">${formatPatientNameCell(row.data)}</button></td>
      ${progressCells}
      <td><button class="mini-button" data-open-questionnaire="${row.record?.id || ""}" data-code="${escapeAttribute(row.data["個人番号"] || "")}" type="button">問診</button></td>
      <td><span class="badge ${row.record?.syncState || "pending"}">${row.record ? syncLabel(row.record) : "未入力"}</span></td>
      <td>${row.record ? formatDate(row.record.updatedAt) : ""}</td>
    `;
    fragment.appendChild(tr);
  }
  if (generation !== recordRefreshGeneration) return;
  const visible = document.body.dataset.view === "records";
  const scrollPositions = [];
  let anchor;
  if (visible) {
    for (let node = recordRows.parentElement; node; node = node.parentElement) {
      if (node.scrollTop || node.scrollLeft || node === document.scrollingElement) {
        scrollPositions.push({ node, top: node.scrollTop, left: node.scrollLeft });
      }
    }
    const scroller = scrollPositions.find(({ top }) => top > 0)?.node;
    if (scroller) {
      const edge = scroller === document.scrollingElement ? 0 : Math.max(0, scroller.getBoundingClientRect().top);
      const row = Array.from(recordRows.rows).find((item) => item.getBoundingClientRect().bottom > edge);
      if (row?.dataset.rowKey) anchor = { key: row.dataset.rowKey, top: row.getBoundingClientRect().top, scroller };
    }
  }
  recordRows.replaceChildren(fragment);
  for (const { node, top, left } of scrollPositions) node.scrollTo({ top, left, behavior: "instant" });
  if (anchor) {
    const row = Array.from(recordRows.rows).find((item) => item.dataset.rowKey === anchor.key);
    if (row) anchor.scroller.scrollBy({ top: row.getBoundingClientRect().top - anchor.top, behavior: "instant" });
  }
  recordRows.querySelectorAll("[data-open-record]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.openRecord) editRecord(button.dataset.openRecord);
      else startRecordForPatient(button.dataset.code);
    });
  });
  recordRows.querySelectorAll("[data-group]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.record) editRecord(button.dataset.record, button.dataset.group);
      else startRecordForPatient(button.dataset.code, button.dataset.group);
    });
  });
  recordRows.querySelectorAll("[data-open-questionnaire]").forEach((button) => {
    button.addEventListener("click", () => {
      openQuestionnaireFromList(button.dataset.openQuestionnaire, button.dataset.code);
    });
  });
}

function formatPatientNameCell(data) {
  return `
    <span class="patient-name-lines list-name-lines">
      <span class="patient-kana">${escapeHtml(data["カナ氏名"] || "")}</span>
      <span class="patient-name">${escapeHtml(data["氏名"] || "")}</span>
    </span>
  `;
}

async function importScheduleCsv(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await readCsvText(file);
    const rows = parseCsv(text);
    if (rows.length < 2) throw new Error("データ行がありません");
    const header = rows[0].map((value) => value.trim());
    const required = SCHEDULE_CSV_HEADERS;
    const missing = required.filter((name) => !header.includes(name));
    if (missing.length) throw new Error(`${missing.join("、")} がありません`);
    const now = new Date().toISOString();
    const group = {
      entityType: "schedule_group",
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, ""),
      customerName: "",
      scheduledDate: "",
      archivedAt: "",
      fileName: file.name,
      recordCount: 0,
      createdAt: now,
      updatedAt: now,
      syncState: "pending",
      lastSyncError: ""
    };
    let count = 0;
    for (const row of rows.slice(1)) {
      const patient = {};
      header.forEach((name, index) => {
        patient[name] = (row[index] || "").trim();
      });
      if (!patient["受診者コード"]) continue;
      await put(SCHEDULE_PATIENTS, {
        entityType: "schedule_patient",
        ...patient,
        id: `${group.id}::${patient["受診者コード"]}`,
        groupId: group.id,
        scheduleGroupId: group.id,
        scheduleGroupName: group.name,
        patientCode: patient["受診者コード"],
        createdAt: now,
        updatedAt: now,
        syncState: "pending",
        lastSyncError: ""
      });
      count += 1;
    }
    group.recordCount = count;
    await put(SCHEDULE_GROUPS, group);
    await setActiveGroup(group.id);
    await refreshScheduleRows();
    await refreshRows();
    if (navigator.onLine) await syncPending();
    toast(`${group.name} を${count}件で登録しました`);
  } catch (error) {
    toast(`受診予定CSVの取込に失敗しました: ${error.message}`, true);
  } finally {
    event.target.value = "";
  }
}

async function readCsvText(file) {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  if (!utf8.includes("�")) return utf8;
  try {
    return new TextDecoder("shift_jis").decode(buffer);
  } catch {
    return utf8;
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const normalized = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    const next = normalized[index + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell.replace(/\r$/, ""));
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

async function loadActiveGroup() {
  const previousId = activeGroup?.id || "";
  const activeId = (await getOne(SETTINGS, "activeScheduleGroupId"))?.value || "";
  const candidate = activeId ? await getOne(SCHEDULE_GROUPS, activeId) : null;
  if (candidate?.archivedAt && isDirty && hasCurrentInput()) {
    activeGroup = candidate;
    updateActiveGroupLabel();
    return;
  }
  if (candidate && !candidate.archivedAt) {
    activeGroup = candidate;
  } else {
    await put(SETTINGS, { key: "activeScheduleGroupId", value: "" });
    await selectLatestScheduleGroupIfNeeded();
    const nextId = (await getOne(SETTINGS, "activeScheduleGroupId"))?.value || "";
    activeGroup = nextId ? await getOne(SCHEDULE_GROUPS, nextId) : null;
  }
  if (previousId && previousId !== activeGroup?.id) resetForm();
  updateActiveGroupLabel();
}

async function setActiveGroup(groupId) {
  activeGroup = await getOne(SCHEDULE_GROUPS, groupId);
  await put(SETTINGS, { key: "activeScheduleGroupId", value: groupId });
  updateActiveGroupLabel();
  await updatePatientSummary();
  updateEntryGuidanceSelection();
}

function updateActiveGroupLabel() {
  if (!activeGroupLabel) return;
  const customer = activeGroup?.customerName ? ` / 顧客: ${activeGroup.customerName}` : "";
  const scheduledDate = activeGroup?.scheduledDate ? ` / 予定日: ${activeGroup.scheduledDate}` : "";
  const archived = activeGroup?.archivedAt ? " / アーカイブ済み（未保存入力を保持中）" : "";
  activeGroupLabel.textContent = activeGroup ? `予定グループ: ${activeGroup.name}${customer}${scheduledDate}${archived}` : "予定グループ未選択";
  activeGroupLabel.classList.toggle("found", Boolean(activeGroup));
  updateEntryGuidanceSelection();
}

async function refreshScheduleRows() {
  if (!scheduleRows) return;
  const focusedScheduleInput = document.activeElement?.closest?.("[data-schedule-group-field]");
  if (focusedScheduleInput && scheduleRows.contains(focusedScheduleInput)) return;
  const showArchived = document.querySelector("#showArchivedSchedules")?.checked || false;
  const groups = (await getAll(SCHEDULE_GROUPS))
    .filter((group) => showArchived || !group.archivedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  scheduleRows.innerHTML = "";
  for (const group of groups) {
    const active = activeGroup?.id === group.id;
    const archived = Boolean(group.archivedAt);
    const disabled = archived ? "disabled" : "";
    const tr = document.createElement("tr");
    tr.className = [active ? "is-active-row" : "", archived ? "is-archived-row" : ""].filter(Boolean).join(" ");
    tr.innerHTML = `
      <td data-label="グループ名"><input class="schedule-group-name-input" data-schedule-group-field="name" data-schedule-group-id="${group.id}" value="${escapeAttribute(group.name || "")}" placeholder="グループ名" ${disabled}></td>
      <td data-label="顧客名"><input class="schedule-customer-input" data-schedule-group-field="customerName" data-schedule-group-id="${group.id}" value="${escapeAttribute(group.customerName || "")}" placeholder="顧客名" ${disabled}></td>
      <td data-label="予定日"><input class="schedule-date-input" type="date" data-schedule-group-field="scheduledDate" data-schedule-group-id="${group.id}" value="${escapeAttribute(group.scheduledDate || "")}" ${disabled}></td>
      <td data-label="ファイル名">${escapeHtml(group.fileName)}</td>
      <td data-label="レコード数">${escapeHtml(group.recordCount)}</td>
      <td data-label="事前問診"><span class="questionnaire-status" data-questionnaire-status="${group.id}">確認中</span></td>
      <td data-label="登録日時">${formatDate(group.createdAt)}</td>
      <td class="schedule-row-actions" data-label="操作">${archived
        ? `<span class="archive-badge">アーカイブ済み</span><button class="ghost" data-restore-group-id="${group.id}" type="button">復元</button>`
        : `<button class="ghost" data-group-id="${group.id}" type="button">${active ? "選択中" : "開く"}</button><button class="ghost" data-questionnaire-detail="${group.id}" type="button">問診状況</button><button class="ghost" data-questionnaire-pdf="${group.id}" type="button">問診案内PDF</button><button class="danger-ghost" data-archive-group-id="${group.id}" type="button">アーカイブ</button>`}
      </td>
    `;
    scheduleRows.appendChild(tr);
    refreshQuestionnaireStatus(group.id);
  }
  scheduleRows.querySelectorAll("[data-schedule-group-field]").forEach((input) => {
    input.addEventListener("change", async () => {
      const saved = await saveScheduleGroupField(input.dataset.scheduleGroupId, input.dataset.scheduleGroupField, input.value);
      if (!saved && input.dataset.scheduleGroupField === "name") {
        input.value = (await getOne(SCHEDULE_GROUPS, input.dataset.scheduleGroupId))?.name || "";
      }
    });
  });
  scheduleRows.querySelectorAll("[data-group-id]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!(await confirmSaveBeforeLeaving())) return;
      await setActiveGroup(button.dataset.groupId);
      resetForm();
      await refreshScheduleRows();
      await refreshRows();
      switchView("entry");
    });
  });
  scheduleRows.querySelectorAll("[data-questionnaire-pdf]").forEach((button) => {
    button.addEventListener("click", () => downloadQuestionnairePackets(button.dataset.questionnairePdf, button));
  });
  scheduleRows.querySelectorAll("[data-questionnaire-detail]").forEach((button) => {
    button.addEventListener("click", () => showQuestionnaireDetails(button.dataset.questionnaireDetail));
  });
  scheduleRows.querySelectorAll("[data-archive-group-id]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!(await confirmSaveBeforeLeaving())) return;
      await archiveScheduleGroup(button.dataset.archiveGroupId);
    });
  });
  scheduleRows.querySelectorAll("[data-restore-group-id]").forEach((button) => {
    button.addEventListener("click", () => restoreScheduleGroup(button.dataset.restoreGroupId));
  });
}

async function showQuestionnaireDetails(groupId) {
  const panel = document.querySelector("#questionnaireScheduleDetail");
  const body = document.querySelector("#questionnaireScheduleRows");
  const title = document.querySelector("#questionnaireScheduleTitle");
  if (!panel || !body || !title) return;
  panel.hidden = false;
  title.textContent = "問診回答状況";
  body.innerHTML = '<tr><td colspan="5">読み込み中です…</td></tr>';
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  try {
    const settings = await getCloudSettings();
    const apiOrigin = new URL(settings.url, location.href).origin;
    const response = await fetch(`${apiOrigin}/api/questionnaire/groups/${encodeURIComponent(groupId)}/status?details=1`, { headers: cloudHeaders(settings) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    title.textContent = `${data.groupName || ""} 問診回答状況`;
    body.innerHTML = data.patients.map((patient) => `
      <tr>
        <td>${escapeHtml(patient.code)}</td>
        <td>${escapeHtml(patient.kana)}<br><strong>${escapeHtml(patient.name)}</strong></td>
        <td><span class="questionnaire-detail-state ${escapeAttribute(patient.status)}">${questionnaireStatusLabel(patient.status)}</span></td>
        <td>${patient.updatedAt ? formatDate(patient.updatedAt) : ""}</td>
        <td>${patient.submittedAt ? formatDate(patient.submittedAt) : ""}</td>
      </tr>`).join("") || '<tr><td colspan="5">受診予定者がいません。</td></tr>';
  } catch (error) {
    body.innerHTML = `<tr><td colspan="5">問診状況を読み込めませんでした: ${escapeHtml(error.message)}</td></tr>`;
  }
}

function questionnaireStatusLabel(status) {
  return { not_issued: "未発行", not_started: "未回答", in_progress: "途中", submitted: "回答済み" }[status] || "未回答";
}

async function refreshQuestionnaireStatus(groupId) {
  const target = scheduleRows?.querySelector(`[data-questionnaire-status="${cssEscape(groupId)}"]`);
  if (!target || !navigator.onLine) {
    if (target) target.textContent = "オフライン";
    return;
  }
  try {
    const settings = await getCloudSettings();
    const apiOrigin = new URL(settings.url, location.href).origin;
    const response = await fetch(`${apiOrigin}/api/questionnaire/groups/${encodeURIComponent(groupId)}/status`, { headers: cloudHeaders(settings) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const submitted = data.counts?.submitted || 0;
    const progress = data.counts?.in_progress || 0;
    target.textContent = `${submitted}/${data.total}済${progress ? `・${progress}途中` : ""}`;
    target.classList.toggle("is-complete", data.total > 0 && submitted === data.total);
  } catch (_) {
    target.textContent = "未確認";
  }
}

async function downloadQuestionnairePackets(groupId, button) {
  if (!navigator.onLine) {
    toast("問診案内PDFの作成にはオンライン接続が必要です", true);
    return;
  }
  if (!window.confirm("このグループの問診専用URLを発行し、案内PDFを作成しますか？\n再作成すると以前のQRコードは無効になります。")) return;
  button.disabled = true;
  try {
    toast("問診案内PDFを作成しています…");
    await syncPending();
    const settings = await getCloudSettings();
    const apiOrigin = new URL(settings.url, location.href).origin;
    const response = await fetch(`${apiOrigin}/api/questionnaire/groups/${encodeURIComponent(groupId)}/packets.pdf`, {
      method: "POST",
      headers: cloudHeaders(settings)
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.error || `HTTP ${response.status}`);
    }
    const disposition = response.headers.get("Content-Disposition") || "";
    const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const fileName = encodedName ? decodeURIComponent(encodedName) : "問診案内.pdf";
    downloadBlob(await response.blob(), fileName);
    toast("問診案内PDFを作成しました");
    await refreshQuestionnaireStatus(groupId);
  } catch (error) {
    toast(`問診案内PDFを作成できませんでした: ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
}

async function saveScheduleGroupField(groupId, field, value) {
  const group = await getOne(SCHEDULE_GROUPS, groupId);
  if (!group) return false;
  if (!SCHEDULE_GROUP_EDIT_FIELDS.includes(field)) return false;
  const normalizedValue = String(value || "").trim();
  if (field === "name" && !normalizedValue) {
    toast("グループ名は空欄にできません", true);
    return false;
  }
  const now = new Date().toISOString();
  const updated = {
    ...group,
    [field]: normalizedValue,
    updatedAt: now,
    syncState: "pending",
    lastSyncError: ""
  };
  await put(SCHEDULE_GROUPS, updated);
  if (field === "name") await cascadeScheduleGroupName(groupId, normalizedValue, now);
  if (activeGroup?.id === groupId) {
    activeGroup = updated;
    updateActiveGroupLabel();
    updateEntryGuidanceSelection();
  }
  if (navigator.onLine) await syncPending();
  const labels = { name: "グループ名", customerName: "顧客名", scheduledDate: "予定日" };
  toast(`${labels[field]}を保存しました`);
  return true;
}

async function cascadeScheduleGroupName(groupId, groupName, updatedAt) {
  const storeNames = [SCHEDULE_PATIENTS, STORE, EXAM_GROUP_VALUES, PROGRESS_SUMMARIES, QUESTIONNAIRE_RESPONSES, RECEPTIONS];
  for (const storeName of storeNames) {
    const items = await getAll(storeName);
    for (const item of items) {
      if (item.groupId !== groupId && item.scheduleGroupId !== groupId) continue;
      await put(storeName, {
        ...item,
        scheduleGroupName: groupName,
        updatedAt,
        syncState: "pending",
        lastSyncError: ""
      });
    }
  }
}

async function archiveScheduleGroup(groupId) {
  const group = await getOne(SCHEDULE_GROUPS, groupId);
  if (!group || group.archivedAt) return;
  const details = [group.scheduledDate ? `予定日: ${group.scheduledDate}` : "予定日: 未設定", `予定者: ${group.recordCount || 0}件`].join("\n");
  const entered = window.prompt(`次の予定グループをアーカイブします。データは削除されず、後から復元できます。\n\n${group.name}\n${details}\n\n確認のためグループ名を入力してください。`);
  if (entered === null) return;
  if (entered.trim() !== group.name) {
    toast("グループ名が一致しないためアーカイブしませんでした", true);
    return;
  }
  const updated = {
    ...group,
    archivedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    syncState: "pending",
    lastSyncError: ""
  };
  await put(SCHEDULE_GROUPS, updated);
  if (activeGroup?.id === groupId) {
    await put(SETTINGS, { key: "activeScheduleGroupId", value: "" });
  }
  await loadActiveGroup();
  await updatePatientSummary();
  await refreshScheduleRows();
  await refreshRows();
  if (navigator.onLine) await syncPending();
  toast(`「${group.name}」をアーカイブしました`);
}

async function restoreScheduleGroup(groupId) {
  const group = await getOne(SCHEDULE_GROUPS, groupId);
  if (!group?.archivedAt) return;
  if (!window.confirm(`予定グループ「${group.name}」を復元しますか？`)) return;
  const updated = {
    ...group,
    archivedAt: "",
    updatedAt: new Date().toISOString(),
    syncState: "pending",
    lastSyncError: ""
  };
  await put(SCHEDULE_GROUPS, updated);
  await refreshScheduleRows();
  if (navigator.onLine) await syncPending();
  toast(`「${group.name}」を復元しました`);
}

async function getPlannedPatient(code) {
  const key = String(code || "").trim();
  if (!key || !activeGroup) return null;
  return (await getOne(SCHEDULE_PATIENTS, `${activeGroup.id}::${key}`)) || null;
}

async function updatePatientSummary() {
  updatePatientAgeDisplay();
  updateIdentityEditButton();
  hydrateEntryCompactPatientLine();
  renderDiagnosisCardResults();
}

function setPatientIdentityEditable(editable) {
  patientIdentityEditable = Boolean(editable);
  getPatientIdentityFields().forEach((field) => {
    field.readOnly = !patientIdentityEditable;
  });
  updateIdentityEditButton();
}

function getPatientIdentityFields() {
  return ["氏名", "カナ氏名", "性別名称", "生年月日"]
    .map((name) => form.elements.namedItem(name))
    .filter(Boolean);
}

function updateIdentityEditButton() {
  if (!identityEditButton) return;
  identityEditButton.textContent = patientIdentityEditable ? "編集中" : "修正";
  identityEditButton.classList.toggle("is-active", patientIdentityEditable);
  identityEditButton.setAttribute("aria-pressed", patientIdentityEditable ? "true" : "false");
}

function updatePatientAgeDisplay() {
  if (!patientAgeDisplay) return;
  const birthValue = form.elements.namedItem("生年月日")?.value || "";
  const birthDate = parseGuidanceDate(birthValue);
  patientAgeDisplay.value = birthDate ? String(ageOnDate(birthDate, new Date())) + "歳" : "";
}

function formatPatientSummary(data) {
  const birthDate = parseGuidanceDate(data["生年月日"] || "");
  const age = birthDate ? ageOnDate(birthDate, new Date()) : null;
  return `
    <span class="patient-name-lines">
      <span class="patient-kana">${escapeHtml(data["カナ氏名"] || "")}</span>
      <span class="patient-name">${escapeHtml(data["氏名"] || "")}</span>
    </span>
    <span class="patient-meta">${escapeHtml(data["性別名称"] || "")}　${age == null ? "年齢不明" : `${age}歳`}　${escapeHtml(data["生年月日"] || "")}</span>
  `;
}

function formatFasting(data) {
  const hours = data["空腹時間（時）"] || "";
  const minutes = data["空腹時間（分）"] || "";
  if (!hours && !minutes) return "";
  if (hours === "空腹") return "空腹";
  return `${hours}時${minutes ? `${minutes}分` : ""}`;
}

async function startRecordForPatient(code, targetGroup = "") {
  if (!(await confirmSaveBeforeLeaving())) return;
  await loadEntryForPersonalNumber(code);
  await switchView("entry");
  if (targetGroup) await openEntryGroup(targetGroup);
}

async function openQuestionnaireFromList(id, code) {
  if (!(await confirmSaveBeforeLeaving())) return;
  editingId = id || null;
  let data = {};
  if (id) {
    const record = await getOne(STORE, id);
    data = record ? await assembleRecordData(record) : {};
  } else {
    const patient = await getPlannedPatient(code);
    data = patient ? plannedToData(patient) : { "個人番号": code || "" };
  }
  setProgrammaticFormChange(() => {
    ["受付番号", "個人番号", "氏名", "カナ氏名", "性別名称", "生年月日"].forEach((key) => {
      const field = form.elements.namedItem(key);
      if (field) field.value = data[key] || "";
    });
  });
  personalValueBeforeEdit = data["個人番号"] || code || "";
  isDirty = false;
  entryGroupDirty = false;
  await updatePatientSummary();
  await switchView("questionnaire");
}

async function editRecord(id, targetGroup = "") {
  if (!(await confirmSaveBeforeLeaving())) return;
  const record = await getOne(STORE, id);
  if (!record) return;
  const data = await assembleRecordData(record);
  editingId = id;
  applyEntryRecordToForm(data);
  isDirty = false;
  entryGroupDirty = false;
  personalValueBeforeEdit = data["個人番号"] || "";
  setPatientIdentityEditable(false);
  await updatePatientSummary();
  await switchView("entry");
  if (targetGroup) await openEntryGroup(targetGroup);
}

function scrollToGroup(targetGroup) {
  if (!targetGroup) return;
  openEntryGroup(targetGroup);
}

async function saveSettings() {
  await put(SETTINGS, { key: "cloudUrl", value: document.querySelector("#cloudUrl").value.trim() });
  await put(SETTINGS, { key: "cloudKey", value: document.querySelector("#cloudKey").value.trim() });
  if (window.AndroidFelica?.request) {
    const successMode = document.querySelector("#feedbackSuccessMode").value;
    await felicaRequest("/feedback/set", {
      mode: successMode,
      successMode,
      errorMode: document.querySelector("#feedbackErrorMode").value,
      vibration: document.querySelector("#feedbackVibration").checked
    });
  }
  toast("同期設定を保存しました");
  if (navigator.onLine) await syncPending();
}

async function loadSettings() {
  document.querySelector("#cloudUrl").value = (await getOne(SETTINGS, "cloudUrl"))?.value || DEFAULT_CLOUD_URL;
  document.querySelector("#cloudKey").value = (await getOne(SETTINGS, "cloudKey"))?.value || "";
  const feedbackSetting = document.querySelector("#cardFeedbackSetting");
  if (window.AndroidFelica?.request) {
    feedbackSetting.hidden = false;
    try {
      const result = await felicaRequest("/feedback/get");
      const legacyMode = result.mode === "vibration" ? "silent" : result.mode;
      document.querySelector("#feedbackSuccessMode").value = result.successMode || legacyMode || "normal";
      document.querySelector("#feedbackErrorMode").value = result.errorMode || legacyMode || "normal";
      document.querySelector("#feedbackVibration").checked = result.vibration ?? result.mode !== "silent";
    } catch {
      document.querySelector("#feedbackSuccessMode").value = "normal";
      document.querySelector("#feedbackErrorMode").value = "normal";
      document.querySelector("#feedbackVibration").checked = true;
    }
  } else {
    feedbackSetting.hidden = true;
  }
}

async function previewFeedback(outcome) {
  if (!window.AndroidFelica?.request) return;
  const successMode = document.querySelector("#feedbackSuccessMode").value;
  await felicaRequest("/feedback/set", {
    mode: successMode,
    successMode,
    errorMode: document.querySelector("#feedbackErrorMode").value,
    vibration: document.querySelector("#feedbackVibration").checked
  });
  await playFelicaFeedback(outcome);
}

async function syncPending() {
  if (!navigator.onLine) {
    toast("オフラインのため未同期として保持します");
    return;
  }
  const settings = await getCloudSettings();
  if (!settings.url) {
    syncMessage.textContent = "クラウド同期API URLを設定すると、オンライン時に自動同期します。";
    return;
  }
  if (syncInProgress) return;
  syncInProgress = true;
  try {
  const pendingRecords = (await getAll(STORE)).filter((record) => record.syncState !== "synced");
  const pendingGroups = (await getAll(EXAM_GROUP_VALUES)).filter((item) => item.syncState !== "synced");
  const pendingProgress = (await getAll(PROGRESS_SUMMARIES)).filter((item) => item.syncState !== "synced");
  const pendingQuestionnaires = (await getAll(QUESTIONNAIRE_RESPONSES)).filter((item) => item.syncState !== "synced");
  const pendingScheduleGroups = (await getAll(SCHEDULE_GROUPS)).filter((item) => item.syncState !== "synced");
  const pendingSchedulePatients = (await getAll(SCHEDULE_PATIENTS)).filter((item) => item.syncState !== "synced");
  const pendingReceptions = (await getAll(RECEPTIONS)).filter((item) => item.syncState !== "synced");
  const pending = [
    ...pendingRecords,
    ...pendingGroups,
    ...pendingProgress,
    ...pendingQuestionnaires,
    ...pendingScheduleGroups,
    ...pendingSchedulePatients,
    ...pendingReceptions
  ];
  for (const item of pending) {
    try {
      await sendToCloud(settings, toSyncEnvelope(item));
      await put(getSyncStoreName(item), { ...item, syncState: "synced", lastSyncError: "", syncedAt: new Date().toISOString() });
    } catch (error) {
      await put(getSyncStoreName(item), { ...item, syncState: "error", lastSyncError: String(error.message || error) });
    }
  }
  await refreshRows();
  await refreshCleanupSummary();
  const failed = [
    ...(await getAll(STORE)),
    ...(await getAll(EXAM_GROUP_VALUES)),
    ...(await getAll(PROGRESS_SUMMARIES)),
    ...(await getAll(QUESTIONNAIRE_RESPONSES)),
    ...(await getAll(SCHEDULE_GROUPS)),
    ...(await getAll(SCHEDULE_PATIENTS)),
    ...(await getAll(RECEPTIONS))
  ].filter((item) => item.syncState === "error").length;
  syncMessage.textContent = failed ? `${failed}件の同期に失敗しました。URLとAPIキーを確認してください。` : "同期が完了しました。";
  } finally {
    syncInProgress = false;
  }
}

async function refreshCleanupSummary() {
  if (!cleanupSummary) return;
  const groupName = activeGroup?.name || "全体";
  const records = await getCleanupCandidates();
  const synced = records.filter((record) => record.syncState === "synced");
  const unsynced = records.filter((record) => record.syncState !== "synced");
  cleanupSummary.textContent = `${groupName}: 同期済 ${synced.length}件 / 未同期・失敗 ${unsynced.length}件`;
  document.querySelector("#deleteSyncedLocal").disabled = synced.length === 0 || unsynced.length > 0;
}

async function getCleanupCandidates() {
  const records = await getAll(STORE);
  return activeGroup ? records.filter((record) => record.scheduleGroupId === activeGroup.id) : records;
}

async function deleteSyncedLocalData() {
  const candidates = await getCleanupCandidates();
  const unsynced = candidates.filter((record) => record.syncState !== "synced");
  const synced = candidates.filter((record) => record.syncState === "synced");
  if (unsynced.length) {
    toast("未同期または同期失敗のデータがあるため削除できません。", true);
    await refreshCleanupSummary();
    return;
  }
  if (!synced.length) {
    toast("削除できる同期済データはありません。");
    return;
  }
  const scope = activeGroup ? `予定グループ「${activeGroup.name}」` : "全体";
  const ok = window.confirm(`${scope} の同期済データ ${synced.length}件をこの端末から削除します。\nクラウド側で受信済みであることを確認してから実行してください。\n\n削除しますか？`);
  if (!ok) return;
  for (const record of synced) {
    await deleteOne(STORE, record.id);
    const groupValues = await getGroupValuesForRecord(record);
    for (const item of groupValues) {
      await deleteOne(EXAM_GROUP_VALUES, item.id);
    }
    await deleteOne(PROGRESS_SUMMARIES, record.id);
    await deleteOne(QUESTIONNAIRE_RESPONSES, questionnaireResponseId(record.patientCode || record.data?.["個人番号"] || ""));
  }
  if (editingId && synced.some((record) => record.id === editingId)) {
    resetForm();
  }
  await refreshRows();
  await refreshCleanupSummary();
  toast(`${synced.length}件の同期済データを端末から削除しました。`);
}

function toSyncEnvelope(item) {
  if (item.entityType) return item;
  if (item.fileName && Object.prototype.hasOwnProperty.call(item, "recordCount")) return { entityType: "schedule_group", ...item };
  if (item.groupId && item["受診者コード"]) return { entityType: "schedule_patient", ...item };
  if (item.groupKey) return { entityType: "exam_group_value", ...item };
  if (item.progress) return { entityType: "progress_summary", ...item };
  return { entityType: "record_header", ...item };
}

function getSyncStoreName(item) {
  const entityType = item.entityType || toSyncEnvelope(item).entityType;
  if (entityType === "questionnaire_response") return QUESTIONNAIRE_RESPONSES;
  if (entityType === "schedule_group") return SCHEDULE_GROUPS;
  if (entityType === "schedule_patient") return SCHEDULE_PATIENTS;
  if (entityType === "exam_group_value") return EXAM_GROUP_VALUES;
  if (entityType === "progress_summary") return PROGRESS_SUMMARIES;
  if (entityType === "reception") return RECEPTIONS;
  if (entityType === "record_header") return STORE;
  return null;
}

async function pullCloud(options = {}) {
  const settings = await getCloudSettings();
  const { silent = false, schedulesOnly = false } = options;
  if (!settings.url) {
    if (!silent) toast("クラウド同期API URLを設定してください", true);
    return;
  }
  if (pullInProgress) return;
  pullInProgress = true;
  try {
    const endpoint = new URL(settings.url, location.href);
    endpoint.pathname = endpoint.pathname.replace(/\/$/, "") + "/delta";
    const cursorKey = `syncCursor::${endpoint.origin}${endpoint.pathname}::${schedulesOnly ? "schedules" : "all"}`;
    const cursor = (await getOne(SETTINGS, cursorKey))?.value || "0";
    endpoint.searchParams.set("cursor", cursor);
    if (schedulesOnly) endpoint.searchParams.set("schedulesOnly", "1");
    const response = await fetch(endpoint, { headers: cloudHeaders(settings), cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { records, cursor: nextCursor } = await response.json();
    if (!Array.isArray(records) || typeof nextCursor !== "string" || !/^\d{1,18}$/.test(nextCursor)) {
      throw new Error("クラウドの差分応答を確認できませんでした");
    }
    let imported = 0;
    let importedSchedules = 0;
    const now = new Date().toISOString();
    for (const cloudRecord of records) {
      const record = normalizeCloudRecord(cloudRecord);
      const storeName = getSyncStoreName(record);
      if (!storeName) continue;
      const isSchedule = storeName === SCHEDULE_GROUPS || storeName === SCHEDULE_PATIENTS;
      if (schedulesOnly && !isSchedule) continue;
      const remoteValue = {
        ...record,
        syncState: "synced",
        lastSyncError: "",
        updatedAt: record.updatedAt || now
      };
      const localValue = await getOne(storeName, remoteValue.id);
      if (storeName === EXAM_GROUP_VALUES && remoteValue.source === "felica_relay" &&
          localValue && localValue.source !== "felica_relay") continue;
      if (localValue?.syncState === "pending" || localValue?.syncState === "error") {
        const mergedValue = mergeWithoutErasing(remoteValue, localValue);
        if (storeName === SCHEDULE_GROUPS) {
          for (const field of SCHEDULE_GROUP_REPLACE_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(localValue, field)) mergedValue[field] = localValue[field];
          }
        }
        await put(storeName, {
          ...mergedValue,
          syncState: localValue.syncState,
          lastSyncError: localValue.lastSyncError || ""
        });
      } else {
        const mergedValue = mergeWithoutErasing(localValue || {}, remoteValue);
        if (storeName === SCHEDULE_GROUPS) {
          for (const field of SCHEDULE_GROUP_REPLACE_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(remoteValue, field)) mergedValue[field] = remoteValue[field];
          }
        }
        await put(storeName, {
          ...mergedValue,
          syncState: "synced",
          lastSyncError: ""
        });
      }
      imported += 1;
      if (isSchedule) importedSchedules += 1;
    }
    await put(SETTINGS, { key: cursorKey, value: nextCursor });
    if (importedSchedules) {
      await selectLatestScheduleGroupIfNeeded();
      await loadActiveGroup();
      await refreshScheduleRows();
    }
    if (imported) {
      await refreshRows();
      await refreshReceptionRows();
    }
    if (!silent) toast(`${imported}件を読み込みました`);
    return true;
  } catch (error) {
    if (!silent) toast(`クラウド読込に失敗しました: ${error.message}`, true);
  } finally {
    pullInProgress = false;
  }
}

function normalizeCloudRecord(record) {
  const entityType = record.entityType || toSyncEnvelope(record).entityType;
  const patientCode = record.patientCode || record.data?.["個人番号"] || record["受診者コード"] || "";
  const patientKey = record.patientKey || `${record.scheduleGroupId || record.groupId || "nogroup"}::${patientCode}`;
  if (entityType === "record_header") {
    return { ...record, entityType, patientKey, id: stableRecordId(record.scheduleGroupId || "", patientCode) || record.id };
  }
  if (entityType === "exam_group_value") {
    return { ...record, entityType, patientKey, id: stableGroupValueId(patientKey, record.groupKey) };
  }
  if (entityType === "progress_summary") {
    return { ...record, entityType, patientKey, id: `progress::${patientKey}` };
  }
  return { ...record, entityType };
}

function hasSyncValue(value) {
  if (value == null) return false;
  if (typeof value === "string") return Boolean(value.trim());
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function mergeWithoutErasing(base, incoming) {
  const merged = { ...(base || {}) };
  for (const [key, value] of Object.entries(incoming || {})) {
    const oldValue = merged[key];
    if (oldValue && value && typeof oldValue === "object" && typeof value === "object" && !Array.isArray(oldValue) && !Array.isArray(value)) {
      merged[key] = mergeWithoutErasing(oldValue, value);
    } else if (hasSyncValue(value) || !hasSyncValue(oldValue)) {
      merged[key] = value;
    }
  }
  if ((incoming?.entityType || base?.entityType) === "exam_group_value") {
    const incomingTime = Date.parse(incoming?.verificationUpdatedAt || "");
    const baseTime = Date.parse(base?.verificationUpdatedAt || "");
    const incomingHasStatus = Object.prototype.hasOwnProperty.call(incoming || {}, "verificationStatus");
    const useIncoming = incomingHasStatus && (!Number.isFinite(baseTime) || !Number.isFinite(incomingTime) || incomingTime >= baseTime);
    const source = useIncoming ? incoming : base;
    ["verificationStatus", "verificationUpdatedAt", "registeredAt", "confirmedAt"].forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(source || {}, field)) merged[field] = source[field];
    });
  }
  return merged;
}

async function syncAndRefresh(options = {}) {
  if (!navigator.onLine) return;
  const now = Date.now();
  const minInterval = options.force ? 0 : 3000;
  if (now - lastAutomaticRefreshAt < minInterval) return;
  lastAutomaticRefreshAt = now;
  await syncPending();
  if (syncInProgress) return;
  await pullCloud({ silent: true });
}

async function prepareSyncSchemaV2() {
  const migrationKey = "syncSchemaV2Reseeded";
  if ((await getOne(SETTINGS, migrationKey))?.value) return;
  const stores = [STORE, EXAM_GROUP_VALUES, PROGRESS_SUMMARIES, QUESTIONNAIRE_RESPONSES, SCHEDULE_GROUPS, SCHEDULE_PATIENTS];
  for (const storeName of stores) {
    const items = await getAll(storeName);
    for (const item of items) {
      const normalized = normalizeCloudRecord(item);
      // Reseed the original id as well. Legacy random ids are retained until
      // the server history has received them, prioritizing recoverability over
      // aggressive local cleanup.
      await put(storeName, { ...item, syncState: "pending", lastSyncError: "" });
      const existing = await getOne(storeName, normalized.id);
      await put(storeName, {
        ...mergeWithoutErasing(existing || {}, normalized),
        syncState: "pending",
        lastSyncError: ""
      });
    }
  }
  await put(SETTINGS, { key: migrationKey, value: true });
}

async function prepareReceptionSync() {
  const migrationKey = "receptionSyncV1Reseeded";
  if ((await getOne(SETTINGS, migrationKey))?.value) return;
  const items = await getAll(RECEPTIONS);
  for (const item of items) {
    await put(RECEPTIONS, {
      ...item,
      entityType: "reception",
      receivedDate: receptionDate(item),
      syncState: "pending",
      lastSyncError: ""
    });
  }
  await put(SETTINGS, { key: migrationKey, value: true });
}

async function selectLatestScheduleGroupIfNeeded() {
  const activeId = (await getOne(SETTINGS, "activeScheduleGroupId"))?.value || "";
  const current = activeId ? await getOne(SCHEDULE_GROUPS, activeId) : null;
  if (current && !current.archivedAt) return;
  if (current?.archivedAt && isDirty && hasCurrentInput()) return;
  const groups = (await getAll(SCHEDULE_GROUPS))
    .filter((group) => !group.archivedAt)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  await put(SETTINGS, { key: "activeScheduleGroupId", value: groups[0]?.id || "" });
}

async function sendToCloud(settings, record) {
  const deviceId = await getSyncDeviceId();
  const response = await fetch(settings.url, {
    method: "POST",
    headers: cloudHeaders(settings),
    body: JSON.stringify({ ...record, syncDeviceId: deviceId })
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

async function getSyncDeviceId() {
  const key = "syncDeviceId";
  const existing = (await getOne(SETTINGS, key))?.value;
  if (existing) return existing;
  const value = crypto.randomUUID();
  await put(SETTINGS, { key, value });
  return value;
}

function cloudHeaders(settings) {
  const headers = { "Content-Type": "application/json" };
  if (settings.key) headers.Authorization = `Bearer ${settings.key}`;
  return headers;
}

async function getCloudSettings() {
  return {
    url: (await getOne(SETTINGS, "cloudUrl"))?.value || DEFAULT_CLOUD_URL,
    key: (await getOne(SETTINGS, "cloudKey"))?.value || ""
  };
}

async function exportCsv() {
  const rows = await getActiveRows();
  const filtered = rows.filter((row) => row.record);
  const questionnaireByPatient = await getQuestionnairesByPatient();
  const merged = filtered.map((row) => {
    const code = row.record.patientCode || row.data["個人番号"] || "";
    const questionnaire = questionnaireByPatient.get(code);
    const questionnaireFields = questionnaire
      ? Object.fromEntries(Object.entries(questionnaire.answers || {}).map(([key, value]) => [`問診:${key}`, value]))
      : {};
    return { ...row, exportData: { ...row.data, ...questionnaireFields } };
  });
  const fields = collectFields(merged.map((row) => ({ data: row.exportData })));
  const lines = [
    ["id", "scheduleGroupName", "createdAt", "updatedAt", "syncState", ...fields],
    ...merged.map((row) => [row.record.id, row.record.scheduleGroupName || "", row.record.createdAt, row.record.updatedAt, row.record.syncState, ...fields.map((field) => row.exportData[field] || "")])
  ];
  const csv = lines.map((line) => line.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const scheduledDate = compactDate(activeGroup?.scheduledDate) || compactDate(localIsoDate(new Date()));
  downloadBlob(blob, `出張健診_${activeGroup?.name || "全体"}_${scheduledDate}.csv`);
}

function downloadScheduleFormat() {
  const csv = `\uFEFF${SCHEDULE_CSV_HEADERS.map(csvCell).join(",")}\r\n`;
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "受診予定CSVフォーマット.csv");
}

function compactDate(value) {
  const date = String(value || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.replaceAll("-", "") : "";
}

async function exportRosters() {
  if (rosterExportInProgress) return;
  if (!activeGroup) {
    toast("予定管理で出力するグループを選択してください", true);
    return;
  }
  if (isDirty && hasCurrentInput()) {
    toast("未保存の入力があります。先に保存してから連名簿を出力してください", true);
    return;
  }
  if (!navigator.onLine) {
    toast("連名簿の作成にはオンライン接続が必要です", true);
    return;
  }
  if (!parseGuidanceDate(activeGroup.scheduledDate || "")) {
    toast("予定管理で予定日を入力してください", true);
    return;
  }
  const createChest = window.confirm("胸部連名簿を作成しますか？");
  const createStomach = window.confirm("胃部連名簿を作成しますか？");
  if (!createChest && !createStomach) {
    toast("連名簿の作成をキャンセルしました");
    return;
  }

  let directoryHandle = null;
  if (window.showDirectoryPicker && !isWindowsDevice()) {
    try {
      directoryHandle = await window.showDirectoryPicker({ mode: "readwrite" });
    } catch (error) {
      if (error?.name === "AbortError") return;
      directoryHandle = null;
    }
  }

  rosterExportInProgress = true;
  const button = document.querySelector("#exportRosters");
  if (button) button.disabled = true;
  try {
    toast("連名簿を作成しています…");
    await syncAndRefresh({ force: true });
    const rows = await getActiveRows();
    const examDate = parseGuidanceDate(activeGroup.scheduledDate || "");
    if (!examDate) throw new Error("予定日を確認してください");
    const common = rows.map(({ data }) => {
      const birthDate = parseGuidanceDate(data["生年月日"] || "");
      return {
        name: data["氏名"] || "",
        nameKana: data["カナ氏名"] || "",
        sex: data["性別名称"] || "",
        age: birthDate ? ageOnDate(birthDate, examDate) : "",
        pneumoconiosis: Boolean(data["塵肺"]),
        asbestos: Boolean(data["アスベスト"]),
        legacyDust: Boolean(data["塵肺・アスベスト"])
      };
    });
    const exports = [
      {
        kind: "chest",
        label: "胸部",
        enabled: createChest,
        fileName: "【胸部XP】巡回照射録.xlsx",
        rows: common.map((item, index) => ({ ...item, filmNumber: rows[index].data["胸部X線フィルム番号"] || "" })).filter((item) => item.filmNumber || item.pneumoconiosis || item.asbestos || item.legacyDust)
      },
      {
        kind: "stomach",
        label: "胃部",
        enabled: createStomach,
        fileName: "【胃部XP】巡回照射録.xlsx",
        rows: common.map((item, index) => ({ ...item, filmNumber: rows[index].data["胃部X線フィルム番号"] || "" })).filter((item) => item.filmNumber)
      }
    ].filter((item) => item.enabled);
    const settings = await getCloudSettings();
    for (const item of exports) {
      const response = await fetch("/api/roster-export", {
        method: "POST",
        headers: cloudHeaders(settings),
        body: JSON.stringify({
          kind: item.kind,
          customerName: activeGroup.customerName || "",
          examDate: localIsoDate(examDate),
          rows: item.rows
        })
      });
      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          detail = (await response.json()).error || detail;
        } catch (_) {
          // Keep the HTTP status when the response is not JSON.
        }
        throw new Error(detail);
      }
      const blob = await response.blob();
      if (directoryHandle) {
        const fileHandle = await directoryHandle.getFileHandle(item.fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else {
        downloadBlob(blob, item.fileName);
      }
    }
    toast(`${exports.map((item) => `${item.label}${item.rows.length}件`).join("・")}の連名簿を保存しました`);
  } catch (error) {
    toast(`連名簿の出力に失敗しました: ${error.message}`, true);
  } finally {
    rosterExportInProgress = false;
    if (button) button.disabled = false;
  }
}

function localIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isWindowsDevice() {
  const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "";
  return /win/i.test(platform);
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function getQuestionnairesByPatient() {
  const items = await getAll(QUESTIONNAIRE_RESPONSES);
  const scoped = activeGroup ? items.filter((item) => item.scheduleGroupId === activeGroup.id) : items;
  return new Map(scoped.map((item) => [item.patientCode || item.data?.["個人番号"] || "", item]));
}

function collectFields(records) {
  const fromForm = Array.from(form.elements).map((field) => field.name).filter(Boolean);
  const fromRecords = records.flatMap((record) => Object.keys(record.data));
  return Array.from(new Set([...fromForm, ...fromRecords]));
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function updateOnlineStatus() {
  const online = navigator.onLine;
  statusEl.textContent = online ? "オンライン" : "オフライン";
  statusEl.classList.toggle("online", online);
  statusEl.classList.toggle("offline", !online);
}

function syncLabel(record) {
  if (record.syncState === "synced") return "同期済";
  if (record.syncState === "error") return "失敗";
  return "未同期";
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("ja-JP", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function cssEscape(value) {
  if (window.CSS?.escape) return CSS.escape(value);
  return String(value).replaceAll('"', '\\"');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function toast(message, isError = false) {
  syncMessage.textContent = message;
  syncMessage.style.background = isError ? "var(--bad)" : "var(--soft)";
  if (!appToast) return;
  const actionControl = document.activeElement?.closest?.("button, input, select, textarea");
  appToast.textContent = message;
  appToast.classList.toggle("error", isError);
  appToast.classList.add("visible");
  if (window.matchMedia("(max-width: 640px)").matches) {
    requestAnimationFrame(() => {
      const toastRect = appToast.getBoundingClientRect();
      document.body.style.setProperty("--toast-reserved-space", `${Math.ceil(toastRect.height + 32)}px`);
      document.body.classList.add("toast-visible");
      if (!actionControl) return;
      const controlRect = actionControl.getBoundingClientRect();
      const overlap = controlRect.bottom + 12 - toastRect.top;
      if (overlap > 0) window.scrollBy({ top: overlap, behavior: "smooth" });
    });
  }
  window.clearTimeout(toast.hideTimer);
  toast.hideTimer = window.setTimeout(() => {
    appToast.classList.remove("visible");
    document.body.classList.remove("toast-visible");
    document.body.style.removeProperty("--toast-reserved-space");
  }, isError ? 7000 : 4000);
}
