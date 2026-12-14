import { Navigate, Route, Routes } from "react-router-dom";
import { RequireAdmin } from "./components/RequireAdmin";
import JobProfitExportPage from "./pages/JobProfitExport";
import { Layout } from "./components/Layout";
import LoginPage from "./pages/Login";
import DashboardPage from "./pages/Dashboard";
import DashboardSettingsPage from "./pages/DashboardSettings";
import ClientsPage from "./pages/Clients";
import AssetsPage from "./pages/Assets";
import AssetTypesPage from "./pages/AssetTypes";
import ApiKeysPage from "./pages/ApiKeys";
import MorePage from "./pages/More";
import ClientImportPage from "./pages/ClientImport";
import ClientDetailPage from "./pages/ClientDetail";
import JobsPage from "./pages/Jobs";
import JobDetailPage from "./pages/JobDetail";
import QuotesPage from "./pages/Quotes";
import QuoteNewPage from "./pages/QuoteNew";
import QuoteDetailPage from "./pages/QuoteDetail";
import InvoicesPage from "./pages/Invoices";
import InvoiceNewPage from "./pages/InvoiceNew";
import InvoiceDetailPage from "./pages/InvoiceDetail";
import PriceBookPage from "./pages/PriceBook";
import PriceBookCategoryPage from "./pages/PriceBookCategory";
import PriceBookItemPage from "./pages/PriceBookItem";
import CalendarPage from "./pages/Calendar";
import SettingsHubPage from "./pages/SettingsHub";
import SettingsPage from "./pages/Settings";
import UISettingsPage from "./pages/UISettings";
import AutomationSettingsPage from "./pages/AutomationSettings";
import SmsTemplatesPage from "./pages/SmsTemplates";
import WhatsappTemplatesPage from "./pages/WhatsappTemplates";
import WhatsappBroadcastPage from "./pages/WhatsappBroadcast";
import SmsBroadcastPage from "./pages/SmsBroadcast";
import FollowUpsPage from "./pages/FollowUps";
import ClientTagsPage from "./pages/ClientTags";
import JobSetupPage from "./pages/JobSetup";
import JobTemplatesPage from "./pages/JobTemplates";
import BundlesPage from "./pages/Bundles";
import BundleDetailPage from "./pages/BundleDetail";
import LeakCheckTemplatesPage from "./pages/LeakCheckTemplates";
import LeakCheckTemplateDetailPage from "./pages/LeakCheckTemplateDetail";
import FinePrintTemplatesPage from "./pages/FinePrintTemplates";
import InventoryPage from "./pages/Inventory";
import InventorySetupPage from "./pages/InventorySetup";
import DispatchPage from "./pages/Dispatch";
import TeamPage from "./pages/Team";
import JobCostingPage from "./pages/JobCosting";
import AnalyticsLayout from "./pages/analytics/AnalyticsLayout";
import AnalyticsDashboardPage from "./pages/analytics/DashboardPage";
import { JobsByCategoryPage, JobsByMonthPage, JobsByStatusPage, PriceBookUsagePage, WinLosePage } from "./pages/analytics/JobsReports";
import {
  AgedReceivablesPage,
  FyTargetPage,
  QuotePipelinePage,
  RevenueByCategoryPage,
  RevenueByMonthPage,
  RevenueBySuburbPage,
  TopClientsPage,
} from "./pages/analytics/RevenueReports";
import { FeedbackByMonthPage, FeedbackRecentPage, LeadSourcesPage } from "./pages/analytics/FeedbackLeadsReports";
import { CostOfOpsCoveragePage, JobProfitabilityPage } from "./pages/analytics/ProfitabilityReports";
import { ActivityTimesheetPage, AllTimesheetsPage, MyTimesheetPage, WeeklyTimesheetsGraphPage, WeeklyTimesheetsPage } from "./pages/analytics/TimesheetReports";
import TasksPage from "./pages/Tasks";
import GooglePostsPage from "./pages/GooglePosts";
import CompliancePage from "./pages/Compliance";
import SuppliersPage from "./pages/suppliers/SuppliersPage";
import SupplierDetailPage from "./pages/suppliers/SupplierDetail";
import BillsPage from "./pages/bills/BillsPage";
import BillDetailPage from "./pages/bills/BillDetail";
import BlogPostsPage from "./pages/BlogPosts";
import TaskDetailPage from "./pages/TaskDetail";
import RealEstatePage from "./pages/RealEstate";
import PropertyDetailPage from "./pages/PropertyDetail";
import MembershipPage from "./pages/Membership";
import GoogleReviewsPage from "./pages/GoogleReviews";
import B2BReferralsPage from "./pages/B2BReferrals";
import ReportsPage from "./pages/Reports";
import ReportTemplateEditorPage from "./pages/ReportTemplateEditor";
import ReportInstancePage from "./pages/ReportInstance";
import SubcontractorsPage from "./pages/Subcontractors";
import SubcontractorDetailPage from "./pages/SubcontractorDetail";
import PurchaseOrderNewPage from "./pages/PurchaseOrderNew";
import PurchaseOrderDetailPage from "./pages/PurchaseOrderDetail";
import CostOfOpsLayout from "./pages/cost-of-ops/CostOfOpsLayout";
import OperatingExpensesPage from "./pages/cost-of-ops/OperatingExpenses";
import LabourPage from "./pages/cost-of-ops/Labour";
import CostOfOperationsPage from "./pages/cost-of-ops/CostOfOperations";
import ProfitabilityPage from "./pages/cost-of-ops/Profitability";
import QuoteCheckerPage from "./pages/cost-of-ops/QuoteChecker";
import KnowledgeBasePage from "./pages/KnowledgeBase";
import KnowledgeCategoryPage from "./pages/KnowledgeCategory";
import KnowledgeArticlePage from "./pages/KnowledgeArticle";
import NotesPage from "./pages/Notes";
import NotesHomePage from "./pages/NotesHome";
import NoteDetailPage from "./pages/NoteDetail";
import NotesTableViewPage from "./pages/NotesTableView";
import NotesCardViewPage from "./pages/NotesCardView";
import NotesGraphViewPage from "./pages/NotesGraphView";
import NotesTagViewPage from "./pages/NotesTagView";
import InboxPage from "./pages/Inbox";
import InboxMessagePage from "./pages/InboxMessage";
import ChannelsPage from "./pages/Channels";
import ChannelConversationDetailPage from "./pages/ChannelConversationDetail";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <RequireAdmin>
            <Layout>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/more" element={<MorePage />} />
                <Route path="/inbox" element={<InboxPage />} />
                <Route path="/inbox/:id" element={<InboxMessagePage />} />
                <Route path="/channels" element={<ChannelsPage />}>
                  <Route path=":id" element={<ChannelConversationDetailPage />} />
                </Route>
                <Route path="/whatsapp-broadcast" element={<WhatsappBroadcastPage />} />
                <Route path="/sms-broadcast" element={<SmsBroadcastPage />} />
                <Route path="/follow-ups" element={<FollowUpsPage />} />
                <Route path="/marketing/google-posts" element={<GooglePostsPage />} />
                <Route path="/marketing/blog-posts" element={<BlogPostsPage />} />
                <Route path="/knowledge" element={<KnowledgeBasePage />} />
                <Route path="/knowledge/categories/:id" element={<KnowledgeCategoryPage />} />
                <Route path="/knowledge/articles/:id" element={<KnowledgeArticlePage />} />
                <Route path="/notes" element={<NotesPage />}>
                  <Route index element={<NotesHomePage />} />
                  <Route path="note/:noteId" element={<NoteDetailPage />} />
                  <Route path="table" element={<NotesTableViewPage />} />
                  <Route path="cards" element={<NotesCardViewPage />} />
                  <Route path="graph" element={<NotesGraphViewPage />} />
                  <Route path="tag/:tagName" element={<NotesTagViewPage />} />
                </Route>
                <Route path="/dispatch" element={<DispatchPage />} />
                <Route path="/tasks" element={<TasksPage />}>
                  <Route path=":id" element={<TaskDetailPage />} />
                </Route>
                <Route path="/jobs" element={<JobsPage />} />
                <Route path="/jobs/export" element={<JobProfitExportPage />} />
                <Route path="/jobs/:id" element={<JobDetailPage />} />
                <Route path="/quotes" element={<QuotesPage />} />
                <Route path="/quotes/new" element={<QuoteNewPage />} />
                <Route path="/quotes/:id" element={<QuoteDetailPage />} />
                <Route path="/invoices" element={<InvoicesPage />} />
                <Route path="/invoices/new" element={<InvoiceNewPage />} />
                <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
                <Route path="/clients" element={<ClientsPage />} />
                <Route path="/assets" element={<AssetsPage />} />
                <Route path="/clients/import" element={<ClientImportPage />} />
                <Route path="/clients/:id" element={<ClientDetailPage />} />
                <Route path="/price-book" element={<PriceBookPage />} />
                <Route path="/price-book/categories/:id" element={<PriceBookCategoryPage />} />
                <Route path="/price-book/items/:id" element={<PriceBookItemPage />} />
                <Route path="/price-book/suppliers" element={<SuppliersPage />} />
                <Route path="/price-book/suppliers/:id" element={<SupplierDetailPage />} />
                <Route path="/bills" element={<BillsPage />} />
                <Route path="/bills/:id" element={<BillDetailPage />} />
                <Route path="/job-costing" element={<JobCostingPage />} />
                <Route path="/analytics" element={<AnalyticsLayout />}>
                  <Route index element={<AnalyticsDashboardPage />} />
                  <Route path="jobs/category" element={<JobsByCategoryPage />} />
                  <Route path="jobs/status" element={<JobsByStatusPage />} />
                  <Route path="jobs/month" element={<JobsByMonthPage />} />
                  <Route path="jobs/win-lose" element={<WinLosePage />} />
                  <Route path="jobs/price-book" element={<PriceBookUsagePage />} />
                  <Route path="jobs/profitability" element={<JobProfitabilityPage />} />
                  <Route path="clients/top" element={<TopClientsPage />} />
                  <Route path="revenue/category" element={<RevenueByCategoryPage />} />
                  <Route path="revenue/month" element={<RevenueByMonthPage />} />
                  <Route path="revenue/suburb" element={<RevenueBySuburbPage />} />
                  <Route path="revenue/receivables" element={<AgedReceivablesPage />} />
                  <Route path="revenue/pipeline" element={<QuotePipelinePage />} />
                  <Route path="revenue/target" element={<FyTargetPage />} />
                  <Route path="revenue/cost-of-ops" element={<CostOfOpsCoveragePage />} />
                  <Route path="feedback/month" element={<FeedbackByMonthPage />} />
                  <Route path="feedback/recent" element={<FeedbackRecentPage />} />
                  <Route path="leads" element={<LeadSourcesPage />} />
                  <Route path="timesheets/mine" element={<MyTimesheetPage />} />
                  <Route path="timesheets/activity" element={<ActivityTimesheetPage />} />
                  <Route path="timesheets/all" element={<AllTimesheetsPage />} />
                  <Route path="timesheets/weekly" element={<WeeklyTimesheetsPage />} />
                  <Route path="timesheets/graph" element={<WeeklyTimesheetsGraphPage />} />
                  <Route path="*" element={<Navigate to="/analytics" replace />} />
                </Route>
                <Route path="/inventory" element={<InventoryPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/team" element={<TeamPage />} />
                <Route path="/compliance" element={<CompliancePage />} />
                <Route path="/real-estate" element={<RealEstatePage />} />
                <Route path="/real-estate/properties/:id" element={<PropertyDetailPage />} />
                <Route path="/membership" element={<MembershipPage />} />
                <Route path="/google-reviews" element={<GoogleReviewsPage />} />
                <Route path="/b2b-referrals" element={<B2BReferralsPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/reports/templates/new" element={<ReportTemplateEditorPage />} />
                <Route path="/reports/templates/:id" element={<ReportTemplateEditorPage />} />
                <Route path="/reports/instances/:id" element={<ReportInstancePage />} />
                <Route path="/subcontractors" element={<SubcontractorsPage />} />
                <Route path="/subcontractors/purchase-orders/new" element={<PurchaseOrderNewPage />} />
                <Route path="/subcontractors/purchase-orders/:id" element={<PurchaseOrderDetailPage />} />
                <Route path="/subcontractors/:id" element={<SubcontractorDetailPage />} />
                <Route path="/settings" element={<SettingsHubPage />} />
                <Route path="/settings/company" element={<SettingsPage />} />
                <Route path="/settings/dashboard" element={<DashboardSettingsPage />} />
                <Route path="/settings/ui-settings" element={<UISettingsPage />} />
                <Route path="/settings/automation" element={<AutomationSettingsPage />} />
                <Route path="/settings/asset-types" element={<AssetTypesPage />} />
                <Route path="/settings/api-keys" element={<ApiKeysPage />} />
                <Route path="/settings/sms-templates" element={<SmsTemplatesPage />} />
                <Route path="/settings/whatsapp-templates" element={<WhatsappTemplatesPage />} />
                <Route path="/settings/client-tags" element={<ClientTagsPage />} />
                <Route path="/settings/job-setup" element={<JobSetupPage />} />
                <Route path="/settings/job-templates" element={<JobTemplatesPage />} />
                <Route path="/settings/bundles" element={<BundlesPage />} />
                <Route path="/settings/bundles/:id" element={<BundleDetailPage />} />
                <Route path="/settings/leak-check-templates" element={<LeakCheckTemplatesPage />} />
                <Route path="/settings/leak-check-templates/:id" element={<LeakCheckTemplateDetailPage />} />
                <Route path="/settings/fine-print-templates" element={<FinePrintTemplatesPage />} />
                <Route path="/settings/inventory-setup" element={<InventorySetupPage />} />
                <Route path="/settings/cost-of-ops" element={<CostOfOpsLayout />}>
                  <Route index element={<Navigate to="operating-expenses" replace />} />
                  <Route path="operating-expenses" element={<OperatingExpensesPage />} />
                  <Route path="labour" element={<LabourPage />} />
                  <Route path="cost-of-operations" element={<CostOfOperationsPage />} />
                  <Route path="profitability" element={<ProfitabilityPage />} />
                  <Route path="quote-checker" element={<QuoteCheckerPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </RequireAdmin>
        }
      />
    </Routes>
  );
}
