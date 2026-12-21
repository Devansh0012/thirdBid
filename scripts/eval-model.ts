// Evaluation only. No parseRequest, projection or agreement with rule predictions.
import { z } from "zod";
import { PolicySchema, type ParseResponse, type PolicyKey, type FieldReview } from "../src/lib/contract";
import { ExtractionSchema, normalizeEvidence, instructions, amountToPaise } from "../src/server/ai/extract";
import { todayIST, resolveRelativeDate } from "../src/server/india-date";
import { EXTRACTION_TIMEOUT_MS, structured } from "../src/server/ai/client";

export const schema = ExtractionSchema.extend({
  clarificationQuestions:z.array(z.object({
    field:PolicySchema.keyof(),question:z.string().min(1).max(200),conflict:z.boolean(),
  })).max(9),
  commercialTerms:z.array(ExtractionSchema.shape.commercialTerms.element.extend({
    kind:z.enum(["tax_basis","invoice_optional","invite_count","quote_deadline","delivery_anchor",
      "payment_terms","multi_item","instruction_ignored","other"]),
  })).max(10),
});

export async function modelOnly(text:string,now:Date):Promise<ParseResponse> {
  const today=todayIST(now);
  const keys=PolicySchema.keyof().options;
  const response=await structured({
    task:"extract_requirements",schema,input:text,effort:"low",timeoutMs:EXTRACTION_TIMEOUT_MS,
    instructions:instructions(today)+" Label each question with its field and whether the buyer supplied conflicting evidence. Classify each commercial term by kind.",
  });
  const r:ParseResponse={fields:{},evidence:{},questions:[],missing:keys,method:"model"};
  if (!response.ok) return {...r,ai:null,fallbackReason:response.status===429?"rate_limit":response.reason};
  const x=response.data;
  normalizeEvidence(x,text);
  r.ai={model:response.model,generatedAt:now.toISOString(),promptVersion:"review-v4-labelled"};
  const review=r.review=Object.fromEntries<FieldReview>(keys.map(k=>[k,{status:"unknown",sources:[]}])) as NonNullable<ParseResponse["review"]>;
  const present=(quote:string)=>!!quote.trim() && text.includes(quote);
  function put(k:PolicyKey,value:unknown,quote:string) {
    if (!present(quote)) return;
    const result=PolicySchema.shape[k].safeParse(value);
    if (!result.success) return;
    Object.assign(r.fields,{[k]:result.data});
    r.evidence[k]=quote;
    const start=text.indexOf(quote);
    review[k]={status:"stated",sources:[{quote,start,end:start+quote.length}]};
  }
  for (const k of ["quantity","deliveryCity","requireWarranty","requireGstInvoice","minEligibleSuppliers","maxAdvancePercent"] as const) {
    const v=x[k];
    if (v) put(k,v.value,v.evidence);
  }
  if (x.item) put("itemDescription",[x.item.name,...x.specifications.filter(s=>present(s.evidence))
    .map(s=>s.name+": "+s.value)].join(", "),x.item.evidence);
  if (x.deliverBy) {
    const d=x.deliverBy;
    const date=d.kind==="absolute"?d.date:d.amount && d.unit && resolveRelativeDate(today,d.amount,d.unit);
    put("deliverByDate",date,d.evidence);
  }
  if (x.budget) {
    const paise=amountToPaise(x.budget);
    put("maxTotalPaise",x.budget.scope==="total"?paise:paise && r.fields.quantity && paise*r.fields.quantity,x.budget.evidence);
  }
  r.commercialTerms=x.commercialTerms.filter(t=>present(t.evidence)).map(t=>({...t,enforced:false}));
  for(const q of x.clarificationQuestions) {
    r.questions.push(q.question);
    review[q.field].question=q.question;
    if (q.conflict) review[q.field].status="conflict";
  }
  r.missing=keys.filter(k=>!(k in r.fields));
  return r;
}
