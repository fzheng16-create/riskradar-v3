# RiskRadar v3.6 验证步骤

每次部署前按顺序走一遍。每一步都写了"应该看到什么"。只要有一步结果不一样，就先停下，不要部署到 production，把截图发给 Claude。

全部用的是项目里的 synthetic 数据，不需要任何真实数据。

| 部分 | 在哪里做 | 大约时间 |
|---|---|---|
| 1. 自动测试 | 终端 | 2 分钟 |
| 2. 本地页面检查 | 浏览器 http://localhost:3000 | 20 分钟 |
| 3. 安全检查 | 终端 | 3 分钟 |
| 4. 上线后检查 | 浏览器 + 终端，先 preview 网址，再 production 网址 | 10 分钟 |

---

## 1. 自动测试

打开终端，进入项目文件夹：

```
cd ~/Downloads/riskradar-v3
```

依次运行下面三条，每条跑完再跑下一条。

```
npm test
```

应该看到：`Test Files  9 passed (9)` 和 `Tests  114 passed (114)`，没有红色的 FAIL。

```
npx tsc --noEmit
```

应该看到：什么都不输出，直接回到下一行提示符。这表示没有类型错误。

```
npm run build
```

应该看到：`✓ Compiled successfully`，最后有一个路由表，里面有 `/`、`/api/analyze`、`/dashboard`、`/merchant`。

---

## 2. 本地页面检查

启动本地网站：

```
npm run dev
```

看到 `Ready` 后，在浏览器打开 http://localhost:3000 。检查完以后回到终端按 Control + C 停止。

### 2A. 消息检查页（首页）

**结论和步骤（v3.3 新版结果页）。** 结果现在先说结论，再说该做什么。点 Try an example 后面的 **Fake delivery text**，再点 **Check risk**，应该看到：
- 最上面一个红色框，大字写着 `Stop. Don't pay, click or reply.`，下面一行 `This looks like a scam.`
- 红框里有 **Do this now**，下面是 3 条带编号的步骤，第 1 条是 `Don't tap the link...`，第 3 条是 `Report it as junk or spam, then delete it.`
- 下面是 **Why**，列出理由和原文证据，不再显示 +多少分
- 分数退到最下面一行小字：`Risk score for reference: 67 / 100 (Block)`

**样例结论和分数。** 依次点每个样例按钮，再点 **Check risk**：

| 样例按钮 | 最上面的结论 | 框的颜色 | 最下面的分数 |
|---|---|---|---|
| Fake delivery text | Stop. Don't pay, click or reply. | 红 | 67 (Block) |
| Gift card boss scam | Stop. Don't pay, click or reply. | 红 | 68 (Block) |
| Fake subscription renewal | Pause. Check before you act. | 黄 | 51 (Review) |
| Unusual invoice payment | Stop. Don't pay, click or reply. | 红 | 71 (Block) |
| Account verification link | Stop. Don't pay, click or reply. | 红 | 69 (Block) |
| Friend dinner split | No warning signs found. | 绿 | 0 (Safe) |
| Normal shipping update | No warning signs found. | 绿 | 0 (Safe) |

每个结果的 **Do this now** 都有 1 到 3 条步骤。Fake subscription renewal 的第 1 条是 `Check your real account or bank app for the charge...`。

**整词匹配（v3.2 修复）。** 把下面每句话粘贴进输入框，点 **Check risk**：

| 粘贴的文字 | 应该看到 |
|---|---|
| `Hi, this is my first order, please send the invoice when ready.` | 0 分，safe。不应该出现 IRS 冒充 |
| `Our team chairs meeting: please reply with your availability.` | 0 分，safe |
| `Join us at https://groups.google.com/g/neighbors and reply` | 没有可疑链接提示 |
| `Your receipt: https://purchase.example.com/r/123` | 没有可疑链接提示，不应该提到 chase |

**仿冒网址（v3.2 修复）：**

| 粘贴的文字 | 应该看到 |
|---|---|
| `Pay here: https://notpaypal.com/login` | 35 分，review，理由是链接提到 paypal 但不是 paypal 自己的网站 |
| `Track at https://www.amazon.co.uk/orders` | 没有可疑链接提示（这是真的亚马逊英国站） |

**字数上限（v3.2 修复）。** 往输入框里粘贴一大段文字，超过 4500 个字符时，输入框右下方会出现 `xxxx / 5000 characters`。到 5000 个字符后就输入不进去了。

**结果会随文字更新（v3.2 修复）。** 先检查一句话，看到结果后，在输入框里改一个字。旧的结果应该消失，需要重新点 **Check risk**。

### 2B. CSV 检查页（/merchant）

点顶部的 CSV 页面，或者打开 http://localhost:3000/merchant 。

**卡账单测试文件。** 点 **Choose CSV file**，选项目里的 `validation/v32-card-statement.csv`。

应该看到：
- 文件名下面写着 `checked 5 of 7 rows as card transactions. Left out 1: money in (refunds, deposits, payments) and blank rows. 1 row needs a manual check.`（虽然第一列叫 ID，也不会被当成店铺订单。没算分的是第 7 行的小额退款，它和之前的消费对得上，所以正常跳过）
- 顶部有 **Act now**、**Check first**、**No action needed** 三个格子，还有一个黄色的 **Check by hand** 格子，数字是 1
- 下面有 **Your to-do list**，写着 `Confirm it was you: 1` 和 `Check by hand: 1`
- 带时间的日期（比如 `12/01/2026 10:30 AM`）都被读出来了
- `$ -5.00`、`USD -5.50`、`(5.25)` 都读成了正常金额
- Los Angeles, CA、CA、Austin TX、United States 这几行都是 safe，不算海外消费
- **Rows to act on** 里只有一行：`=1+1 Hotel Lumiere`，左边的标签写着 **Confirm it was you**（黄色），理由是 Much bigger than your usual purchases，下面一行 `What to do:` 写着具体做法，最下面小字 `Score 40 / 100`
- 页面最下面有 **Needs a manual check** 部分，列出第 5 行 Corner Cafe，左边标签是 **Check by hand**，问题是 Amount couldn't be read，金额显示原文 `N/A`

**重复选同一个文件（v3.2 修复）。** 再点一次 **Choose CSV file**，选同一个文件。页面应该重新读一次，不会没反应。

**导出时的公式保护。** 点 **Download CSV**，用 Numbers 或 Excel 打开下载的文件。`=1+1 Hotel Lumiere` 那一格应该显示成文字 `'=1+1 Hotel Lumiere`，不会被算成 2。

**店铺订单测试文件。** 选 `validation/v32-store-orders.csv`。

应该看到：
- 文件名下面写着 `checked 7 of 9 rows as store orders. 2 rows need a manual check.`
- **Your to-do list** 写着 `Don't ship yet: 1`（红色）、`Verify customer: 1`（黄色）、`Check by hand: 2`
- A1 的 US 和 United States 不算国家不一致，是 safe
- A9（eli 的 300 美元订单）的标签是 **Verify customer**，小字 Score 30，理由只有 Much larger than a typical order，**不应该**有 Large first order，因为 eli 更早的第一单是 A8
- A5（fay 的 400 美元订单）的标签是 **Don't ship yet**（红色），小字 Score 61，点开这一行能看到 Billing and shipping countries differ、Much larger than a typical order、Large first order
- 把 A5 的状态改成 confirmed fraud 后，to-do list 里的 `Don't ship yet` 应该消失
- **Needs a manual check** 里有两行：A6（`-45`，Negative order total）和 A7（`0`，Order total is 0）。负数订单不会再被悄悄变成正数去算分

**切换文件类型时清空状态（v3.2 修复）。** 在 A9 那行把状态从 pending 改成 looks fine。然后把右上角的类型菜单从 Detect file type 换成 Card or bank statement，再换回 Detect file type。A9 的状态应该回到 pending。

**正负号和存疑交易（v3.2 新功能）。** 选 `validation/v32-signs.csv`。这个文件里消费是负数，收入是正数。

应该看到：
- 文件名下面写着 `checked 3 of 12 rows as card transactions. Left out 2: money in (refunds, deposits, payments) and blank rows. 7 rows need a manual check.`
- 算分的 3 行都是 Corner Cafe，都不需要处理，所以 **Rows to act on** 是空的。**Your to-do list** 只有 `Check by hand: 7`。第 3 行写的是 `7.00-`（负号在后面），也被正确读成一笔消费
- 正常跳过的 2 行：第 4 行 PAYROLL DEPOSIT（工资收入）和第 5 行 Corner Cafe refund 6.00（和之前的消费对得上）
- **Needs a manual check** 里有 7 行，顺序和问题如下：

| 行 | 内容 | 金额原文 | 问题 |
|---|---|---|---|
| 6 | Gadget Depot | 49.99 | Money in that isn't explained（正数，但看不出是退款或收入，可能是正负号写反了） |
| 7 | Refund Gadget World | 89.00 | Refund with no matching charge（文件里没有这家的消费） |
| 8 | Corner Cafe refund | 50.00 | Refund bigger than what was paid（退款比付过的钱还多） |
| 9 | QX Digital | 0.00 | Amount is 0 |
| 10 | Row 10 | -12.00 | No description |
| 11 | Corner Cafe | -4.00 | Date is missing |
| 12 | Corner Cafe | 空 | Amount is missing |

- 每一行右边都有状态菜单，可以改成 looks fine 或 confirmed fraud，上方括号里的 pending 数会跟着变少

**导出里也有动作和存疑交易。** 在这个文件的页面点 **Download CSV**，打开后第三列叫 `action`。最后 7 行的 action 列写着 `Check by hand`，level 列写着 `manual check`，score 列是空的，amount 列是文件里的原文。换成店铺订单文件再导出，A5 那行的 action 是 `Don't ship yet`。

**PDF。** 点 **Download PDF**，能打开。Summary 下面有 **To-do list**，然后是 **Rows to act on**，每一项第一行是大写的动作加名字（比如 `DON'T SHIP YET: A5 · fay@example.com`），下面是 `What to do:` 和 `Why:`，分数在灰色小字里。上传过 `v32-signs.csv` 时，PDF 最后有 **Needs a manual check** 部分，每项以 `CHECK BY HAND:` 开头，列出那 7 行。

### 2C. Dashboard（/dashboard）

做完 2A 和 2B 后打开 http://localhost:3000/dashboard 。

应该看到：
- 最上面是 **Your to-do list**，每行一个数字加一个动作。如果按顺序做完 2B，最后一个文件是 `v32-signs.csv`，这里只有 `7  Check by hand`（如果你在 2B 里改过状态，数字会少一些）
- 想看更完整的样子：点 **Clear saved results**，再点 **Sample store orders**。to-do list 应该是 `4  Don't ship yet`（红色）、`3  Ship with signature`、`2  Contact customer first`（黄色）。**Next up** 里每行左边是动作，右边小字是分数
- 统计数字是你最后上传的那个文件的。`v32-signs.csv` 的 Rows checked 是 3，下面有一个黄色框写着 `Needs a manual check: 7 (7 pending)`
- 你在首页检查过的消息记录
- **Download PDF report** 和 **Download CSV** 都能下载
- Clear 按钮下面有一行：Results are saved only in this browser. On a shared computer, clear them when you are done.

**坏数据不会让页面崩（v3.2 修复）。** 在 Dashboard 页面打开浏览器的开发者控制台（Chrome：Option + Command + J；Safari 需要先在设置的"高级"里打开"开发"菜单，再按 Option + Command + C）。在控制台粘贴下面这行，按回车：

```
localStorage.setItem("riskradar:last-csv", "{broken"); localStorage.setItem("riskradar:checks", "[1,2,3]"); location.reload();
```

应该看到：页面正常显示，CSV 和消息记录部分显示 Nothing checked yet 之类的空状态，不会白屏或报错。

最后点 **Clear saved results**，把测试数据清掉。

### 2E. 反馈和学习（v3.4）

先在 Dashboard 点 **Clear saved results**（如果有这个按钮），从干净的状态开始。如果之前试过这部分，再点 **Forget all of these**。

**消息检查后回头标对错。**
1. 回首页，点样例 **Normal shipping update**，点 Check。结果是 `No warning signs found.`
2. 结果下面有一个 **Was this right?** 框，三个按钮：`It was a scam`、`It was fine`、`Not sure yet`
3. 点 **It was a scam**。应该看到：`Sorry it missed this one. This counts as a missed scam.`，下面出现一个输入框，问 `Which words or links gave it away?`
4. 在输入框里输入 `should arrive thursday, me@example.com`，点 **Remember these**。应该看到：`Saved: should arrive thursday. Your next checks will look for it.` 后面跟着 `Left out me@example.com`，说明邮箱这类个人信息不会被存
5. 再点一次 Check（同一条消息）。这次应该是黄色的 `Pause. Check before you act.`，Why 里写着 `A phrase you flagged before`，参考分数 35

**Dashboard 的准确率。** 打开 /dashboard，应该看到：
- **How accurate it's been**：`Message checks: right 0 of 1 you answered (0%)`，下面小字 `Caught 0 scams · 0 false alarms · missed 1 · 1 waiting for your answer`（第 5 步那次还没回答）
- **What RiskRadar learned from you**：一个标签 `should arrive thursday`，旁边有 ×
- **Message checks** 列表里，第 5 步那次右边有 `Was it a scam?` 加 **Yes** / **No**。点 **Yes**，它变成 `You said: scam`，准确率变成 `right 1 of 2 you answered (50%)`，`Caught 1 scams`
- 点 **Download feedback log**，打开 `riskradar-feedback-log.csv`。第一行是表头，`right` 列一行写 `no (missed)`，一行写 `yes`。文件里没有消息原文

**CSV 里记住确认过的商户。**
1. 去 /merchant，点 **Sample card statement**。找到 `QX DIGITAL SVCS` 那行，现在是黄色，动作 `Call your bank`，参考分数 45
2. 把它的状态改成 **confirmed fraud**。这行下面出现按钮 **Remember this merchant for next time**，点它
3. 应该看到：按钮变成 `Remembered. Future files will flag this merchant.`，旁边有 Forget。同一行马上变成红色，动作 `Dispute this charge`，原因那行写着 `You marked this merchant as fraud before.`，参考分数 70
4. 回 Dashboard，**How accurate it's been** 下面多了一行 `Latest file: 1 of 1 reviewed flags were real (100%)`，学到的内容里多了 `QX DIGITAL SVCS`
5. 换成 **Sample store orders**，把 `dan.park@example.com` 的任意一行改成 confirmed fraud，再点 **Remember this customer for next time**。dan.park 的三行（1004、1006、1012）都应该从黄色变成红色 `Don't ship yet`，参考分数 64

**删除学到的内容。** 在 Dashboard 点标签旁边的 ×，它就消失。点 **Forget all of these**，学到的内容全部清空，但消息记录和 CSV 结果还在。回首页再检查 Normal shipping update，又回到 `No warning signs found.`

最后点 **Clear saved results**，把测试数据清掉。

### 2F. 求职诈骗（v3.5）

在首页的 Try an example 里多了三个样例，每个点一下再点 Check risk：

1. **Fake remote job (tasks)**：红色 `Stop. Don't pay, click or reply.`，参考分数 73。Why 依次是 `Asks you to pay to get a job`、`Hiring through a chat app or personal email`、`Job that sounds too easy for the pay`。第一步写着 `Don't pay anything to get a job.`
2. **Fake job check scam**：红色，参考分数 75，第一条原因是 `Asks you to pay to get a job`，引用了 `"send the rest"`
3. **Real interview invite**：绿色 `No warning signs found.`，参考分数 0。这条是正常的面试邀请，不应该被标出来

再手动试一条中文的，把下面这句粘贴进输入框：

```
急招兼职，在家刷单日结，先交200元押金就能开始做任务，加微信 abc123
```

应该是红色，参考分数 73，原因里引用了 `"押金"`、`"微信"` 和 `"刷单"`。

再试一条"帮人收钱转钱"的：

```
Hi, we found your resume online and think you'd be a great fit for our remote Payment Processing Agent position. You'll receive payments into your account from our clients and transfer the funds to our partners, keeping 10% commission.
```

应该是红色，参考分数 66，第一条原因是 `Asks you to move money through your account`，第一步是 `Never let a job use your bank account to receive or pass on money.`

最后试一条不是求职的消息，确认不会误报：

```
Please pay the security deposit for the apartment by Friday
```

应该是绿色 `No warning signs found.`

### 2G. 截图检查（v3.6）

测试用的两张截图已经在项目里：`tests/fixtures/job-scam-screenshot.png`（英文求职诈骗）和 `tests/fixtures/zh-part-time-screenshot.png`（中文刷单兼职）。

1. 首页输入框下面有一个虚线框，写着 **Or check a screenshot**，里面有 **Choose image** 按钮
2. 点 **Choose image**，选 `job-scam-screenshot.png`。应该先看到 `Getting the text reader ready…`，再看到 `Reading the text… N%`。第一次要几秒钟，之后会快一些
3. 读完后输入框里自动填上了截图里的英文，下面有一行 `Read from your screenshot. If a word came out wrong, fix it above and press Check risk again.`，并且自动出结果：红色 `Stop. Don't pay, click or reply.`，参考分数 73
4. 把 `zh-part-time-screenshot.png` 直接拖进虚线框。输入框里应该是 `急招兼职，在家刷单日结，先交 200 元押金就能开始做任务，加微信 abc123`，结果红色，参考分数 73
5. **粘贴：** 在 Finder 里打开其中一张图，按 Shift + Control + Command + 4 框选图片（截图会存到剪贴板），回到 RiskRadar 首页按 Command + V。应该和第 2、3 步一样自动读出并检查
6. **格式限制：** 选一个 PDF 或 HEIC 文件，应该显示 `Use a PNG, JPG or WebP screenshot.`，不会出结果

**确认图片没有上传（可选）：** 打开浏览器开发者工具的 Network 标签，再做一次第 2 步。只应该看到 `/ocr/...` 开头的文件和 `/api/analyze`，没有其他网站，也没有上传图片。`/api/analyze` 的请求内容里只有文字。

### 2D. 每个页面的底部

每个页面最下面都有这句话：RiskRadar gives a second opinion, not a guarantee: it can miss scams, and it is not financial or legal advice. Demo data is synthetic. Messages are checked in memory and not stored; CSV files are read in your browser and never uploaded.

---

## 3. 安全检查（本地）

保持 `npm run dev` 在一个终端窗口里运行，另开一个终端窗口运行下面的命令。

**安全响应头：**

```
curl -sI http://localhost:3000/ | grep -iE "x-frame|content-security|strict-transport|x-content|referrer|permissions"
```

应该看到 6 行：`X-Frame-Options: DENY`、`Content-Security-Policy: frame-ancestors 'none'; ...`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`、`Strict-Transport-Security: max-age=31536000`。

**超长文字会被拒绝：**

```
python3 -c 'import json;print(json.dumps({"text":"a"*5001}))' > /tmp/long.json && curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/api/analyze -H 'content-type: application/json' --data @/tmp/long.json
```

应该看到：`400`

**请求频率限制：**

```
for i in $(seq 1 31); do curl -s -o /dev/null -w "%{http_code} " -X POST http://localhost:3000/api/analyze -H 'content-type: application/json' -d '{"text":"hello"}'; done; echo
```

应该看到：前 30 个是 `200`，最后一个是 `429`。如果刚才在页面上检查过很多次，`429` 可能会早一点出现，这也是正常的。等一分钟后再跑就会重新计数。

**依赖漏洞：**

```
npm audit
```

应该看到：`found 0 vulnerabilities`

---

## 4. 上线后检查

先部署到 preview，用 preview 网址走下面的步骤。全部通过后再部署 production，然后用 https://riskradar.amplify.app 再走一遍。下面把网址写成 `你的网址`，换成实际的网址。

1. 打开 `你的网址`，重复 2A 里的样例结论表，至少检查 Fake delivery text（红框 Stop，67）和 Friend dinner split（绿框 No warning signs found，0），再检查 `notpaypal.com` 那一句（35 review）。
2. 打开 `你的网址/merchant`，上传三个测试文件，结果应该和 2B 一样。
3. 打开 `你的网址/dashboard`，能看到刚才的结果，然后点 **Clear saved results**。
4. 在终端检查响应头：

```
curl -sI 你的网址/ | grep -iE "x-frame|content-security|strict-transport|x-content|referrer|permissions"
```

应该看到和第 3 部分一样的 6 行。

5. 检查超长文字，把第 3 部分那条命令里的 `http://localhost:3000` 换成你的网址，应该看到 `400`。

线上的频率限制不一定能测出 `429`，因为 Amplify 可能同时开好几个服务器，每个各自计数。只要请求都返回 `200`、没有报错就算通过。

---

## 记录

| 项目 | 本地 | preview | production |
|---|---|---|---|
| 自动测试 114 个通过 | ☐ | | |
| 截图检查 | ☐ | ☐ | ☐ |
| 求职诈骗识别 | ☐ | ☐ | ☐ |
| 反馈、准确率和记住关键词 | ☐ | ☐ | ☐ |
| 结论、步骤和样例分数 | ☐ | ☐ | ☐ |
| CSV 动作标签和待办清单 | ☐ | ☐ | ☐ |
| 整词匹配和仿冒网址 | ☐ | ☐ | ☐ |
| 字数上限和结果更新 | ☐ | ☐ | ☐ |
| CSV 卡账单文件 | ☐ | ☐ | ☐ |
| CSV 店铺订单文件 | ☐ | ☐ | ☐ |
| 正负号和存疑交易 | ☐ | ☐ | ☐ |
| 导出公式保护 | ☐ | | |
| Dashboard 和坏数据测试 | ☐ | ☐ | ☐ |
| 安全响应头 | ☐ | ☐ | ☐ |
| 超长文字 400 | ☐ | ☐ | ☐ |
| npm audit 0 | ☐ | | |
