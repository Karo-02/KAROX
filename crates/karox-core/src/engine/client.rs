use anyhow::{Context, Result};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct Aria2Client {
    endpoint: String,
    secret: Option<String>,
    client: Client,
}

#[derive(Debug, Deserialize)]
struct RpcResponse<T> {
    result: Option<T>,
    error: Option<RpcError>,
}

#[derive(Debug, Deserialize)]
struct RpcError {
    code: i64,
    message: String,
}

impl Aria2Client {
    pub fn new(endpoint: impl Into<String>, secret: Option<String>) -> Self {
        Self {
            endpoint: endpoint.into(),
            secret,
            client: Client::new(),
        }
    }

    pub async fn call<T: for<'de> Deserialize<'de>>(
        &self,
        method: &str,
        params: Vec<Value>,
    ) -> Result<T> {
        let mut final_params = Vec::new();
        if let Some(token) = &self.secret {
            final_params.push(json!(format!("token:{}", token)));
        }
        final_params.extend(params);

        let body = json!({
            "jsonrpc": "2.0",
            "id": uuid::Uuid::new_v4().to_string(),
            "method": method,
            "params": final_params,
        });

        let resp = self
            .client
            .post(&self.endpoint)
            .json(&body)
            .send()
            .await
            .context("Failed to send RPC request to Aria2")?;

        let rpc_res: RpcResponse<T> = resp
            .json()
            .await
            .context("Failed to deserialize RPC response")?;

        if let Some(err) = rpc_res.error {
            anyhow::bail!("Aria2 RPC error ({}): {}", err.code, err.message);
        }

        rpc_res
            .result
            .context("Missing result in successful RPC response")
    }

    pub async fn add_uri(
        &self,
        uris: Vec<String>,
        options: Option<Value>,
    ) -> Result<String> {
        let mut params = vec![json!(uris)];
        if let Some(opts) = options {
            params.push(opts);
        }
        self.call::<String>("aria2.addUri", params).await
    }

    pub async fn pause(&self, gid: &str) -> Result<String> {
        self.call::<String>("aria2.pause", vec![json!(gid)]).await
    }

    pub async fn unpause(&self, gid: &str) -> Result<String> {
        self.call::<String>("aria2.unpause", vec![json!(gid)]).await
    }

    pub async fn remove(&self, gid: &str) -> Result<String> {
        self.call::<String>("aria2.remove", vec![json!(gid)]).await
    }

    pub async fn tell_status(&self, gid: &str) -> Result<Value> {
        self.call::<Value>("aria2.tellStatus", vec![json!(gid)]).await
    }
}
