// v3.5: job and recruiting scams.
import { describe, expect, it } from "vitest";
import { analyze } from "@/lib/analyze";
import { SAMPLES } from "@/data/samples";
import { jobContext } from "@/lib/rules";

const byName = (n: string) => SAMPLES.find((s) => s.name === n)!.input;
const ids = (text: string) => analyze({ text }).reasons.map((r) => r.ruleId);

describe("job scam samples", () => {
  it("a task job with a registration fee and Telegram is a likely scam", () => {
    const r = analyze(byName("Fake remote job (tasks)"));
    expect(r.level).toBe("block");
    expect(r.reasons.map((x) => x.ruleId)).toEqual(["job_upfront_fee", "job_off_channel", "job_too_good"]);
    expect(r.steps[0]).toMatch(/Don't pay anything to get a job/);
    expect(r.reasons[2].explanation).toMatch(/earn \$200 to \$500 per day/);
  });

  it("a fake check job is a likely scam", () => {
    const r = analyze(byName("Fake job check scam"));
    expect(r.level).toBe("block");
    expect(r.reasons[0].ruleId).toBe("job_upfront_fee");
    expect(r.reasons[0].explanation).toMatch(/send the rest/);
  });

  it("a normal interview invite stays safe", () => {
    const r = analyze(byName("Real interview invite"));
    expect(r.level).toBe("safe");
    expect(r.score).toBe(0);
  });
});

describe("job rules", () => {
  it("asks for ID and bank details plus a personal email", () => {
    const r = analyze({
      text: "Hi Alex, I'm the hiring manager at Brightline Logistics. No interview needed for the remote admin assistant role. Send a photo of your driver's license and your bank account details to brightline.hr@gmail.com today.",
    });
    expect(r.level).toBe("block");
    expect(r.reasons.map((x) => x.ruleId)).toContain("job_personal_data");
    expect(r.reasons.find((x) => x.ruleId === "job_off_channel")!.explanation).toMatch(/brightline\.hr@gmail\.com/);
  });

  it("understands Chinese part-time task scams", () => {
    const r = analyze({ text: "急招兼职，在家刷单日结，先交200元押金就能开始做任务，加微信 abc123" });
    expect(r.level).toBe("block");
    expect(r.reasons.map((x) => x.ruleId)).toEqual(expect.arrayContaining(["job_upfront_fee", "job_off_channel", "job_too_good"]));
  });

  it("only fires when the message is about a job", () => {
    expect(jobContext("Please pay the security deposit for the apartment by Friday")).toEqual([]);
    expect(ids("Please pay the security deposit for the apartment by Friday")).toEqual([]);
    expect(ids("Our office manager will WhatsApp you the details for dinner on Friday")).toEqual([]);
  });

  it("doesn't flag normal job wording", () => {
    expect(ids("Your job application was received. We'll email you if you're selected for an interview.")).toEqual([]);
    expect(ids("The role is 8 hours per day, salary $65,000.")).toEqual([]);
    expect(ids("Our recruiter will email you from jobs@example.com to set up an interview.")).toEqual([]);
  });

  it("other samples keep their results", () => {
    for (const s of SAMPLES) expect(analyze(s.input).level).toBe(s.expected);
  });
});

describe("more job signals", () => {
  it("a payment agent job that moves money through your account is a likely scam", () => {
    const r = analyze({
      text: "Hi, we found your resume online and think you'd be a great fit for our remote Payment Processing Agent position. You'll receive payments into your account from our clients and transfer the funds to our partners, keeping 10% commission.",
    });
    expect(r.level).toBe("block");
    expect(r.reasons[0].ruleId).toBe("job_money_mule");
    expect(r.steps[0]).toMatch(/Never let a job use your bank account/);
    expect(r.reasons.map((x) => x.ruleId)).toContain("job_unsolicited");
  });

  it("Chinese money-moving part-time jobs are caught", () => {
    const r = analyze({ text: "招聘兼职，需要用你的银行卡帮忙转账，跑分日结，每单返利" });
    expect(r.level).toBe("block");
    expect(r.reasons[0].ruleId).toBe("job_money_mule");
  });

  it("mystery shopper with a check is a likely scam", () => {
    const r = analyze({
      text: "We are hiring mystery shoppers in your area. You'll get a check for $1,950. Deposit the check and send the rest through a money transfer service to rate it.",
    });
    expect(r.level).toBe("block");
    expect(r.reasons.map((x) => x.ruleId)).toEqual(expect.arrayContaining(["job_upfront_fee", "job_too_good"]));
  });

  it("an interview with the camera off over chat needs a check", () => {
    const r = analyze({ text: "Interview for the customer support role will be audio only interview with camera off on Teams chat." });
    expect(r.level).toBe("review");
    expect(r.reasons[0].ruleId).toBe("job_off_channel");
  });

  it("a recruiter reaching out alone stays safe, and normal job posts aren't flagged", () => {
    const outreach = analyze({ text: "Hi Sam, I came across your resume on our careers site. Would you like to chat about the analyst role?" });
    expect(outreach.level).toBe("safe");
    expect(outreach.reasons[0]?.ruleId).toBe("job_unsolicited");
    expect(ids("Cashier position: greet customers and process payments at the register. $18 per hour.")).toEqual([]);
    expect(ids("Personal assistant role at a law office, full-time, apply on our website.")).toEqual([]);
  });
});
