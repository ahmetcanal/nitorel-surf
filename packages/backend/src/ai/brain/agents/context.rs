use crate::{ai::llm::models::Message, BackendResult};

// TODO: should we return Vec<BackendResult> for non atomic batch apis?
pub trait ContextManager {
    fn get_context(&self, key: &str) -> BackendResult<Vec<Message>>;
    fn remove_context_messages(&mut self, key: &str, message_ids: &[String]) -> BackendResult<()>;
    fn populate_context_content(&mut self, key: &str, message_ids: &[String]) -> BackendResult<()>;
    fn add_resources(&mut self, key: &str, resource_ids: &[String]) -> BackendResult<()>;
    fn add_url(&mut self, key: &str, url: &str) -> BackendResult<()>;
    fn add_urls(&mut self, key: &str, urls: &[String]) -> BackendResult<Vec<BackendResult<()>>>;
    // TODO: this is mainly for backwards compatibility, we should phase it out
    fn get_sources_xml(&self, key: &str) -> BackendResult<String>;
    fn get_citation(&self, key: &str, message_id: &str, cited_text: &str) -> BackendResult<String>;
}
