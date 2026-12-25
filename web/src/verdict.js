// The words and marks for each legal status. Colour is never the only signal: each has its own shape.
export const VERDICTS = {
  noc: { stamp: 'NOC issued', short: 'NOC issued', color: '--ok', icon: 'M4 10.5 8.2 15 16 5.5',
    means: 'The authority shows an approved plan and an issued NOC or final sanction.' },
  plan: { stamp: 'Plan approved, NOC not shown', short: 'Plan approved only', color: '--part', icon: 'M4 10h12',
    means: 'The layout plan is approved, but the list does not show an NOC or final sanction. Ask the society for its NOC letter.' },
  revoked: { stamp: 'Approval cancelled or disputed', short: 'Cancelled or disputed', color: '--warn', icon: 'M10 4v8M10 15.4v.2',
    means: 'The authority says an approval was cancelled, withdrawn or is disputed. Read its wording below before you pay anything.' },
  illegal: { stamp: 'On the illegal list', short: 'On illegal list', color: '--bad', icon: 'M5 5l10 10M15 5 5 15',
    means: 'The authority has put this name on its list of illegal housing schemes.' },
  mixed: { stamp: 'Official lists disagree', short: 'Lists disagree', color: '--warn', icon: 'M10 4v8M10 15.4v.2',
    means: 'One official list approves this name and another calls it illegal. They may cover different parts. Ask both authorities about your exact plot.' },
  gov: { stamp: 'Named by PHATA', short: 'Named by PHATA', color: '--none', icon: 'M3 8l7-4 7 4M5 8v7M10 8v7M15 8v7M3 16h14',
    means: 'Punjab’s housing agency names this among its schemes in the Rawalpindi region, but its page shows no approval status. Ask PHATA about your exact plot.' },
  sector: { stamp: 'Islamabad sector', short: 'Islamabad sector', color: '--none', icon: 'M4 4h12v12H4zM10 4v12M4 10h12',
    means: 'This is a sector, not a private scheme, so the scheme lists do not cover it as a whole. Check the title of the exact house or plot with CDA.' },
  none: { stamp: 'Not on CDA or RDA lists', short: 'Not on CDA or RDA lists', color: '--none', icon: 'M7 7.5a3 3 0 1 1 3.8 3.4c-.6.3-.8.7-.8 1.6M10 15.4v.2',
    means: 'We found no entry with exactly this name. That does not make it legal or illegal: DHA, cantonments, cooperative societies, older neighbourhoods and roads may not be on these lists.' },
};
export const icon = (v, cls = 'vi') => `<svg class="${cls}" viewBox="0 0 20 20" aria-hidden="true"><path d="${VERDICTS[v].icon}"/></svg>`;
export const chip = (v) => `<span class="v v-${v}">${icon(v)}${VERDICTS[v].short}</span>`;
export const seal = (v) => `<div class="seal v-${v}"><span class="disc">${icon(v)}</span><div><h3>${VERDICTS[v].stamp}</h3><p>${VERDICTS[v].means}</p></div></div>`;
export const stamp = (v) => `<span class="stamp v-${v}">${icon(v)}${VERDICTS[v].stamp}</span>`;
