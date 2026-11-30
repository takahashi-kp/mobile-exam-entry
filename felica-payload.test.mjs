import assert from "node:assert/strict";
import test from "node:test";
import { mergeFelicaExamGroup } from "./felica-payload.mjs";
import { bytesToHex, decodeFelicaExamPayload, encodeFelicaExamPayload, eventHashFor, extractFelicaExamPayload, inspectFelicaExamPayload, patientHashFor } from "./felica-payload.mjs";

test("confirmed exam groups fit into one FeliCa payload", () => {
  const confirmed = (groupKey, values) => ({ groupKey, values, verificationStatus: "confirmed", confirmedAt: "2026-09-28T01:02:00.000Z" });
  const payload = encodeFelicaExamPayload({
    groupId: "visit-1",
    patientCode: "2026071501",
    scheduledDate: "2026-09-28",
    groupValues: [
      confirmed("便区分", { "便区分": "2回" }),
      confirmed("視力", { "視力右裸眼": "1.2", "視力右矯正": "1.5", "視力左裸眼": "0.8", "視力左矯正": "2.0" }),
      confirmed("X線", { "胸部X線フィルム番号": "12345", "胃部X線フィルム番号": "54321", "塵肺": "該当" }),
      confirmed("食後", { "空腹時間（時）": "空腹", "空腹時間（分）": "" }),
      confirmed("尿", { "尿蛋白定性": "－", "尿糖定性": "±", "尿潜血": "＋", "尿ウロビリノーゲン定性": "＋＋", "ケトン体（アセトン体）": "＋＋＋", "尿PH": "6.5" }),
      confirmed("血圧", { "1回目最高血圧": "120", "1回目最低血圧": "80", "2回目最高血圧": "118", "2回目最低血圧": "78" }),
      confirmed("脈", { "脈拍": "72" }),
      confirmed("身体", { "身長": "170.1", "体重": "65.2", "腹囲": "82.3" }),
      confirmed("聴力", { "聴力(右)1000Hz": "所見なし", "聴力(左)1000Hz": "所見あり", "聴力(右)4000Hz": "所見なし", "聴力(左)4000Hz": "所見あり" }),
      confirmed("採血", { "採血確認": "済" }),
      confirmed("診察", { "巡回診察": "異常所見あり", "結膜貧血": "要観察", "甲状腺腫大": "放置可", "その他": "要受診" })
    ]
  });
  const decoded = inspectFelicaExamPayload(payload);
  assert.ok(payload.length <= 96);
  assert.equal(payload.length, 81);
  assert.equal(decoded.groups.length, 11);
  assert.equal(decoded.confirmedBitmap, 0x7ff);
  assert.match(bytesToHex(payload), /^[0-9A-F]+$/);
  const restored = decodeFelicaExamPayload(payload);
  assert.equal(restored.patientHash, patientHashFor("visit-1", "2026071501"));
  assert.equal(restored.eventHash, eventHashFor("visit-1"));
  assert.equal(restored.scheduledDate, "2026-09-28");
  assert.equal(restored.groupValues.find((item) => item.groupKey === "身体").values["身長"], "170.1");
  assert.equal(restored.groupValues.find((item) => item.groupKey === "血圧").values["1回目最高血圧"], "120");
  assert.equal(restored.groupValues.find((item) => item.groupKey === "診察").values["その他"], "要受診");
});

test("legacy version 1 cards remain readable", () => {
  const legacy = Uint8Array.from([0x4d, 0x45, 0x50, 0x31, 1, 0xfc, 0xd9, 0xb8, 0x82, 0, 0, 0, 0, 0, 0]);
  const decoded = inspectFelicaExamPayload(legacy);
  assert.equal(decoded.version, 1);
  assert.equal(decoded.eventHash, null);
  assert.equal(decoded.scheduledDate, "");
});

test("a booth updates only its own group and rejects other identities or dates", () => {
  const context = { groupId: "visit-1", patientCode: "001", scheduledDate: "2026-11-30" };
  const item = (groupKey, values) => ({ groupKey, values, verificationStatus: "confirmed" });
  const original = encodeFelicaExamPayload({
    ...context, groupValues: [item("身体", { "身長": "170.1" }), item("脈", { "脈拍": "61" })]
  });
  const update = { ...context, groupValues: [item("脈", { "脈拍": "72" })] };
  const merged = decodeFelicaExamPayload(mergeFelicaExamGroup(original, "脈", update));
  assert.equal(merged.groupValues.find(({ groupKey }) => groupKey === "身体").values["身長"], "170.1");
  assert.equal(merged.groupValues.find(({ groupKey }) => groupKey === "脈").values["脈拍"], "72");
  for (const mismatch of [{ scheduledDate: "2026-12-01" }, { scheduledDate: "" }, { groupId: "visit-2" }, { patientCode: "002" }]) {
    assert.throws(() => mergeFelicaExamGroup(original, "脈", { ...update, ...mismatch }));
  }
});

test("draft groups are not written to the card", () => {
  const payload = encodeFelicaExamPayload({
    groupId: "visit-1",
    patientCode: "1",
    groupValues: [{ groupKey: "身体", verificationStatus: "draft", values: { "身長": "170.0" } }]
  });
  const decoded = inspectFelicaExamPayload(payload);
  assert.equal(decoded.confirmedBitmap, 0);
  assert.deepEqual(decoded.groups, []);
});

test("newest valid A/B card slot is extracted", () => {
  const hex = [
    "4D4558310100170000000F016CACFACB", "4D45503101FCD9B88200000000000000",
    ...Array(5).fill("00000000000000000000000000000000"),
    "4D4558310101160000000F016CACFACB", "4D45503101FCD9B88200000000000000",
    ...Array(5).fill("00000000000000000000000000000000")
  ];
  const slot = extractFelicaExamPayload(hex.map((value, number) => ({ number, hex: value })));
  assert.equal(slot.index, 0);
  assert.equal(slot.sequence, 23);
  assert.equal(bytesToHex(slot.payload), "4D45503101FCD9B882000000000000");
});
