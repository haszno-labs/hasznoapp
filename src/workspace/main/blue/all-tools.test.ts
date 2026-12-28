// Every tool of Haszno's as the server named and marked them in December 2026, for the tests that go through all of them.
// * changes something, ! may take something away; the others are reads by the server's own word.
// Copied by hand, so a tool that Haszno adds later is not here. One that costs is asked by default all the same: Haszno marks it as
// no read, and saysItCosts (needs-owner.ts) reads "Costs … credits" in its description. Only a new tool that is marked a read and
// says nothing of its price would run without a yes; the app cannot know of that one.
import type { ToolDef } from './logic'

const NAMES = `
agent_diagnostic_report* analysis_get* analysis_market analysis_site_check* analysis_skill analysis_start* api_call! api_call_status api_describe api_list api_read approve_order!
automation_finish_run* automation_get_run automation_list automation_next_run* automation_publish_article* automation_report_run* automation_save_article* automation_skill blog_access blog_check*
blog_get blog_list blog_publish! blog_save* blog_skill blog_submit* blog_unpublish! blog_upload_image* blog_withdraw* booking_add_closure* booking_apply_setup* booking_delete_resource!
booking_delete_service! booking_get_setup booking_list_appointments booking_publish! booking_set_hours! booking_set_theme* booking_upsert_resource* booking_upsert_service* calculate_shipping_fee*
cancel_order! canvas_change* canvas_list canvas_put* canvas_remove! capabilities catalog_add_to_import_list* catalog_apply_recommended_prices! catalog_approve_proposals* catalog_bulk_edit_products! catalog_connect_supplier! catalog_create_product*
catalog_create_rule* catalog_delete_rule! catalog_discard_import_list! catalog_find_suppliers catalog_get_fx_protection catalog_get_market_offers catalog_get_price_history
catalog_get_recommended_price_status catalog_get_shop_pricing catalog_get_variants catalog_list_categories catalog_list_feed_titles catalog_list_import_list catalog_list_price_batches
catalog_list_products catalog_list_proposals catalog_list_rules catalog_list_supplier_counts catalog_preview_price_undo* catalog_preview_recommended_prices* catalog_price_trial catalog_push_to_shop*
catalog_reject_proposals* catalog_reprice_shop* catalog_run_rule* catalog_search_catalogue catalog_set_feed_title! catalog_set_fx_protection! catalog_set_shop_pricing! catalog_set_variants!
catalog_stage_starter_products* catalog_toggle_listing* catalog_update_product* catalog_update_rule* compare_sales create_coupon* create_order_invoice! create_order_shipping_label!
create_purchase_draft* cv_apply_patch* cv_get cv_get_schema cv_get_version cv_list_versions cv_read_pdf cv_replace! cv_restore_version! cv_review cv_save_variant* data_delete! data_delete_collection!
data_get data_list data_put* data_usage decide_return! delete_coupon! docs_read docs_search editor_finish* editor_next_request* editor_report* email_template_check email_template_create*
email_template_edit* email_template_get email_template_preview email_template_publish! email_template_skill email_template_undo* email_template_variants* email_templates_list film_style_skill
fitness_check_in! fitness_list_classes fitness_search_members forward_order! get_approval_threshold get_billing_subscription get_billing_summary get_cashflow_report get_conversation_messages
get_customer get_daily_report get_epr_statement get_fulfilment_settings get_loyalty_settings get_notification_prefs get_order get_research_brief get_return get_shipping_rules get_shop_settings
get_store_stats get_warranty_claim google_growth_skill google_page_check google_text_results incoming_messages job_apply_packet job_external_applications job_form_answers* job_get
job_report_application* jobs_search list_abandoned_carts list_approvals list_auto_emails list_billing_history list_campaigns list_conversations list_coupons list_customers list_dispatch_delay_alerts
list_loyalty_history list_occasions list_orders list_pending_orders list_restock list_returns list_reviews list_shipments list_shop_connections list_supplier_orders list_unpaid_cod
list_warranty_claims list_watched_competitors mark_conversation_read* mark_order_cod_refused! market_brand* market_changes* market_competitors* market_deal_check* market_domain_keywords*
market_domain_overview* market_domain_traffic* market_find_product* market_keyword_gap* market_keyword_metrics* market_offers* market_offers_bulk* market_price_gaps* market_price_history*
market_price_index* market_price_watch! market_prices* market_shop_products* market_shops_by_technology* market_sold_out* market_usage marketing_video_create* marketing_video_get* marketing_video_list
marketing_video_register* marketing_video_upload_url* memory_forget! memory_list memory_recall memory_remember* merchant_tools_skill mobile_app_check mobile_app_create* mobile_app_list
mobile_app_skill mobile_app_update! moderate_review! modules_activate! modules_cancel! modules_disable! modules_enable* modules_list_my modules_list_prices modules_manifest modules_resume!
onboarding_skill order_diagnostics_skill reject_order! reply_to_conversation! repo_add_commit* repo_comment* repo_get_change repo_list repo_list_changes repo_list_runs repo_propose_change*
repo_read_file repo_search repo_skill repo_state repo_tree request_campaign_start! resolve_dispatch_delay_alert* restaurant_get_menu restaurant_get_qr_design restaurant_get_site restaurant_list_orders
restaurant_save_dish! restaurant_set_order_state! restaurant_set_qr_design* restaurant_set_sold_out* save_campaign_draft* set_approval_threshold! set_order_note* set_shipping_rules! ship_order!
shop_accept_counter! shop_cancel_reservation! shop_chat_unread shop_clear_draft! shop_complete_reservation! shop_counter_offer! shop_create_ad* shop_delete_inquiry! shop_delete_saved_search!
shop_get_ad shop_get_chat_thread shop_get_draft shop_get_my_ad shop_import_from_url* shop_job_applicant_cv_download shop_job_applicant_update! shop_job_applicants_list shop_job_apply! shop_job_cv_get
shop_job_cv_upload* shop_job_matches shop_job_my_applications shop_job_profile_delete! shop_job_profile_get shop_job_profile_save! shop_job_profile_sectors shop_job_profile_update* shop_job_withdraw!
shop_list_categories shop_list_chat_threads shop_list_favorites shop_list_inquiries shop_list_messages shop_list_my_ads shop_list_reservations shop_list_saved_searches shop_make_chat_offer!
shop_mark_inquiry_read* shop_mark_sold! shop_moderation_appeal* shop_moderation_list shop_open_chat! shop_partner_profile_get* shop_partner_profile_update* shop_partner_syndication_remove!
shop_partner_syndication_upsert* shop_partner_syndications_list shop_price_hint shop_remove_background* shop_renew_ad* shop_reply_inquiry! shop_reserve_ad* shop_respond_chat_offer!
shop_respond_reservation! shop_review* shop_save_draft* shop_save_search* shop_search_ads shop_send_chat_message! shop_send_inquiry! shop_send_message! shop_set_ad_status! shop_set_favorite*
shop_set_seller_profile* shop_suggest_from_photos* shop_update_ad* shop_update_saved_search* shop_upload_image* shop_watch_price* site_builder_skill site_starter site_topic* social_list_posts
social_retry_post! social_save_post! store_apply_text_batch! store_diagnose store_get_product store_get_text_batch store_list_products store_preview_text_batch* store_set_product_keywords!
store_sync_products* store_update_product_texts! stores_overview switch_auto_email! today update_conversation_status* update_coupon* update_loyalty_settings! update_notification_prefs*
update_occasion! update_shop_settings! video_project_create* video_project_get video_project_list video_project_render* video_project_render_status video_project_sources video_project_update!
watch_competitor! webshop_add_section* webshop_apply_theme_patch* webshop_attach_image* webshop_blog_get webshop_blog_list webshop_blog_save* webshop_create_page* webshop_describe_widget
webshop_designs webshop_draft_task_report* webshop_draft_task_skill webshop_draft_task_status webshop_draft_task_stop* webshop_draft_task_submit* webshop_draft_task_take* webshop_duplicate_page*
webshop_get_theme webshop_inspect webshop_inspect_page webshop_list webshop_list_pages webshop_list_widgets webshop_page_batch* webshop_preview_url webshop_publish! webshop_remove_section!
webshop_reorder_sections* webshop_set_brand* webshop_set_page_seo* webshop_undo* webshop_unpublish_page! webshop_update_content* webshop_update_navigation* webshop_validate`
export const ALL_TOOLS: readonly ToolDef[] = NAMES.trim().split(/\s+/).map((n) => ({
  name: `haszno_${n.replace(/[*!]$/, '')}`, description: n, inputSchema: { type: 'object' }, annotations: { readOnlyHint: !/[*!]$/.test(n), destructiveHint: n.endsWith('!') }
}))
