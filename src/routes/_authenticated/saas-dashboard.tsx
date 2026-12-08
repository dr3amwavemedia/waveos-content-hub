import { createFileRoute, redirect, Link } from '@tanstack/react-router';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { Activity, ArrowUpRight, BarChart3, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { getSaaSDashboard } from '@/lib/saas-dashboard.functions';
import { saasOwnerAllowed } from '@/lib/saas-metrics';
import { SOCIAL_PLANS, type SocialPlan } from '@/lib/social-plans';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';

const dashboardQuery = queryOptions({queryKey:['owner-saas-dashboard'],queryFn:()=>getSaaSDashboard(),staleTime:60000});
export const Route = createFileRoute("/_authenticated/saas-dashboard")({
  beforeLoad: async () => {
    const {data} = await supabase.auth.getUser();
    if (!data.user) throw redirect({to:'/auth'});
    const roles = await supabase.from('user_roles').select('role').eq('user_id',data.user.id);
    if (roles.error || !saasOwnerAllowed((roles.data ?? []).map(r=>r.role))) throw redirect({to:'/home'});
  },
  head:()=>({meta:[{title:'SaaS Dashboard — WaveOS'},{name:'description',content:'Owner-only WaveOS subscription revenue, accounts and operational reporting.'},{property:'og:title',content:'SaaS Dashboard — WaveOS'},{property:'og:description',content:'WaveOS SaaS subscription and account reporting.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex'}]}),
  component:SaaSDashboard,
});
const money = (amount:number,currency:string)=>new Intl.NumberFormat('en-US',{style:'currency',currency}).format(amount/100);
const planName = (plan:string)=>plan in SOCIAL_PLANS ? SOCIAL_PLANS[plan as SocialPlan].name : plan;
function KPI({label,value,detail}:{label:string;value:string|number;detail:string}) {
  return <div className="min-w-0 rounded-lg border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold text-foreground">{value}</p><p className="mt-2 text-xs text-muted-foreground">{detail}</p></div>;
}
function SaaSDashboard() {
  const query = useQuery(dashboardQuery);
  if (!query.data) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">SaaS Dashboard</h1>
        <p role="status" className="text-sm text-muted-foreground">
          {query.isError ? "Subscription reporting couldn’t load." : "Loading subscription reporting…"}
        </p>
        {query.isError && <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>}
      </div>
    );
  }
  const {metrics:m,workspaces,lifecycle,invoiceAvailable,lifecycleAvailable,measuredAt} = query.data;
  const revenue = Object.entries(m.revenue);
  return <div className="space-y-5">
    <header className="flex items-start justify-between gap-3"><div><p className="text-xs text-primary">WAVEOS APP · OWNER</p><h1 className="mt-1 text-2xl font-semibold text-foreground sm:text-3xl">SaaS Dashboard</h1><p className="mt-2 text-xs text-muted-foreground">Updated {new Date(measuredAt).toLocaleString()} · Subscription records only</p></div><Button variant="outline" size="icon" aria-label="Refresh SaaS metrics" disabled={query.isFetching} onClick={()=>query.refetch()}><RefreshCw className="h-4 w-4"/></Button></header>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><KPI label="MRR" value="Unavailable" detail="Recurring price and discount history is not stored."/><KPI label="Active subscribers" value={m.activeSubscribers} detail="Paid active workspace subscriptions"/><KPI label="New subscription records" value={m.newRecords} detail="Created this month · not activation dates"/><KPI label="Past due / failed" value={m.pastDue} detail="Current status or recorded payment failures"/></div>
    <Tabs defaultValue="overview"><div className="overflow-x-auto"><TabsList className="h-11 w-max"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="subscribers">Subscribers</TabsTrigger><TabsTrigger value="plans">Plans</TabsTrigger><TabsTrigger value="revenue">Revenue</TabsTrigger><TabsTrigger value="usage">Usage</TabsTrigger><TabsTrigger value="health">System Health</TabsTrigger></TabsList></div>
    <TabsContent value="overview" className="space-y-5 pt-3"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><KPI label="Active workspaces" value={m.activeWorkspaces} detail="Active, non-demo OS workspaces"/><KPI label="Trials" value={m.trials} detail="Stripe-linked trial subscriptions"/><KPI label="Scheduled cancellations" value={m.scheduledCancellations} detail="Cancel at period end"/><KPI label="Canceled records" value={m.canceledRecords} detail="Current canceled status · churn rate unavailable"/></div><History timeline={m.timeline} invoiceAvailable={invoiceAvailable}/><section><h2 className="mb-3 flex items-center gap-2 font-semibold"><Activity className="h-4 w-4 text-primary"/>Recent subscription activity</h2>{m.subscriptions.length ? <div className="divide-y divide-border">{[...m.subscriptions].sort((a,b)=>b.updated_at.localeCompare(a.updated_at)).slice(0,6).map(s=><div key={s.workspace_id} className="flex justify-between gap-3 py-3 text-sm"><div><p>{workspaces.find(w=>w.id===s.workspace_id)?.name ?? 'Workspace'}</p><p className="text-xs text-muted-foreground">{planName(s.plan)} · {s.status.replaceAll('_',' ')}</p></div><span className="text-xs text-muted-foreground">{new Date(s.updated_at).toLocaleDateString()}</span></div>)}</div>:<Empty text="No Stripe-linked production subscriptions yet."/>}<p className="mt-2 text-xs text-muted-foreground">Latest stored updates, not a complete subscription event history.</p></section></TabsContent>
    <TabsContent value="subscribers" className="space-y-3 pt-3"><div className="flex items-center justify-between"><h2 className="font-semibold">Subscribers</h2><Button asChild variant="outline" size="sm"><Link to="/os-data">OS Data<ArrowUpRight className="ml-2 h-4 w-4"/></Link></Button></div>{m.subscriptions.length ? m.subscriptions.map(s=><div key={s.workspace_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-4"><div><p className="text-sm font-medium">{workspaces.find(w=>w.id===s.workspace_id)?.name}</p><p className="text-xs text-muted-foreground">{planName(s.plan)} · {s.billing_interval ?? 'Interval not reported'}</p></div><span className="text-xs text-primary">{s.status.replaceAll('_',' ')}</span></div>):<Empty text="No Stripe-linked production subscriptions yet. Internal test accounts and unfinished checkouts are excluded."/>}</TabsContent>
    <TabsContent value="plans" className="pt-3"><h2 className="mb-3 font-semibold">Active plan mix</h2><div className="grid gap-3 sm:grid-cols-3">{m.planMix.map(p=><KPI key={p.plan} label={planName(p.plan)} value={p.count} detail="Active paid subscriptions"/>)}</div><p className="mt-3 text-xs text-muted-foreground">Current plan names from WaveOS plan configuration. No price changes.</p></TabsContent>
    <TabsContent value="revenue" className="space-y-4 pt-3"><h2 className="font-semibold">Recorded subscription receipts</h2>{invoiceAvailable && revenue.length ? <div className="grid grid-cols-2 gap-3">{revenue.map(([currency,value])=><KPI key={currency} label={currency} value={money(value,currency)} detail="Paid invoice amounts · stored coverage only"/>)}</div>:<Empty text={invoiceAvailable?'No paid WaveOS subscription invoices recorded.':'Subscription invoice coverage is unavailable.'}/>}<History timeline={m.timeline} invoiceAvailable={invoiceAvailable}/><p className="text-xs text-muted-foreground">Gross recorded invoice payments, grouped by invoice creation month; not net revenue, refunds or Stripe payout totals.</p></TabsContent>
    <TabsContent value="usage" className="space-y-3 pt-3"><KPI label="Active OS workspaces" value={m.activeWorkspaces} detail="Workspace status; excludes demo workspaces"/><Empty text="Product usage and engagement history are not available in the current reporting model."/></TabsContent>
    <TabsContent value="health" className="space-y-3 pt-3"><h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-success"/>Recorded lifecycle checks</h2>{lifecycleAvailable && lifecycle.length ? lifecycle.map(row=><div key={row.workspace_id} className="flex justify-between gap-3 border-b border-border py-3 text-sm"><span>{workspaces.find(w=>w.id===row.workspace_id)?.name}</span><span className={row.last_error?'text-warning':'text-muted-foreground'}>{row.last_error?'Check needs attention':row.state}</span></div>):<Empty text="No lifecycle check records available."/>}<p className="text-xs text-muted-foreground">Service uptime, error rate and webhook-delivery health are unavailable. Lifecycle records are not an uptime monitor.</p></TabsContent>
    </Tabs>
  </div>;
}
function Empty({text}:{text:string}) {return <p className="border-y border-border py-6 text-sm text-muted-foreground">{text}</p>;}
function History({timeline,invoiceAvailable}:{timeline:Array<{month:string;workspaces:number;revenue:Record<string,number>}>;invoiceAvailable:boolean}) {
 return <section><h2 className="mb-3 flex items-center gap-2 font-semibold"><BarChart3 className="h-4 w-4 text-analytics"/>Growth & recorded revenue</h2><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Month</th><th>OS workspaces*</th><th>Paid invoices</th></tr></thead><tbody>{timeline.map(row=><tr key={row.month} className="border-t border-border"><td className="py-3">{row.month}</td><td>{row.workspaces}</td><td>{!invoiceAvailable?'Unavailable':Object.entries(row.revenue).map(([c,v])=>money(v,c)).join(' · ') || 'No recorded receipts'}</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-muted-foreground">*Cumulative creation dates of workspaces still stored. Subscriber growth and monthly churn require historical activation/cancellation events and are unavailable.</p></section>;
}
