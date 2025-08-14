import os
import json
import queue
import threading
import requests
from flask import Flask, Response, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
from datetime import datetime
from langchain.callbacks.base import BaseCallbackHandler
from langchain.agents import Tool, initialize_agent, AgentType
from langchain.tools import StructuredTool
from langchain_community.tools.tavily_search import TavilySearchResults
from langchain_openai import ChatOpenAI
from langchain.schema import SystemMessage, LLMResult

# Import your custom tools from tools.py
from tools import get_competitor_prices, get_internal_hotel_data, get_key_performance_indicators

# --- 1. SETUP ---
load_dotenv()
app = Flask(__name__)
CORS(app)

# --- 2. REAL-TIME STREAMING HANDLER ---
class StreamingCallbackHandler(BaseCallbackHandler):
    """Callback handler to stream agent actions and outputs to a queue."""
    def __init__(self, queue):
        self.queue = queue

    def on_llm_start(self, serialized, prompts, **kwargs) -> None:
        self.queue.put(f"event: llm_start\ndata: {json.dumps({'prompts': prompts})}\n\n")

    def on_agent_action(self, action, **kwargs):
        self.queue.put(f"event: agent_action\ndata: {json.dumps({'tool': action.tool, 'tool_input': action.tool_input})}\n\n")

    def on_tool_end(self, output, **kwargs):
        self.queue.put(f"event: tool_end\ndata: {json.dumps({'output': output})}\n\n")
    
    def on_llm_end(self, response: LLMResult, **kwargs) -> None:
        self.queue.put(f"event: llm_end\ndata: {json.dumps({'message': 'Thinking complete.'})}\n\n")

# --- 3. MODEL AND STATIC TOOLS ---
llm = ChatOpenAI(temperature=0, model_name="gpt-4", streaming=True)
search_tool = TavilySearchResults(name="InternetSearch")

# --- 4. MAIN AGENT CONTROLLER ---
@app.route('/api/get_price_recommendation', methods=['POST'])
def run_agent_funnel():
    q = queue.Queue()
    data = request.get_json()
    
    target_date = data.get('date', datetime.now().strftime("%Y-%m-%d"))
    details = data.get('details', '')
    total_rooms = data.get('total_rooms', 100)
    base_occupancy = data.get('base_occupancy', 60)
    
    tools = [
        Tool(
            name="GetCompetitorPrices",
            func=lambda city_str: get_competitor_prices(city=city_str, date=target_date),
            description="Use this to get hotel room prices for competitors for a specific city. The date is handled automatically."
        ),
        Tool(
            name="GetInternalHotelMetrics",
            func=lambda *args, **kwargs: get_internal_hotel_data(date=target_date, total_rooms=total_rooms, base_occupancy=base_occupancy),
            description="Use this to get the hotel's internal data like booking pace, day of the week, lead time, and current occupancy."
        ),
        StructuredTool.from_function(
            name="GetKeyPerformanceIndicators",
            func=get_key_performance_indicators,
        ),
        search_tool
    ]

    def stream():
        def run_agent_in_thread():
            agent_persona = SystemMessage(content="You are 'Ampli-AI', an expert hotel revenue management strategist.")
            
            main_task = (
    f"Your task is to recommend a transient (single) room price for Montreal for the date: {target_date}. The hotel has {total_rooms} rooms total."
    f"1. Get competitor prices for at least 10 hotels. "
    f"2. Get the hotel's internal metrics. Note the 'current_occupancy_percent'. "
    f"3. Search the internet for relevant events. "
    f"4. Synthesize all data to decide on a final 'recommended_price'. "
    f"5. AFTER you decide the price, call GetKeyPerformanceIndicators. "
    f"Consider these user instructions: {details}. "
    f"First, write your full analysis in markdown with the headings: ### Competitor Analysis, ### Internal Metrics & Demand Factors, ### Pricing Rationale, and ### Final Recommended Price. "
    f"CRITICAL: After your text analysis, append a final JSON object on a new line that looks EXACTLY like this, filled with the data you found (do not include the JSON in a code block): "
    f'---JSON_START---'
    f'{{"recommended_price": <number>,"competitors": [{{"name": "<hotel_name>","price": <number>,"source": "<source>"}}], "kpis": {{"adr": <number>,"revpar": <number>,"projected_occupancy_percent": <number>,"projected_revenue": <number>}}}}'
    f'---JSON_END---'
)

            agent = initialize_agent(tools, llm, agent=AgentType.OPENAI_FUNCTIONS, verbose=True, system_message=agent_persona, callbacks=[StreamingCallbackHandler(q)])
            
            try:
                result = agent.invoke({"input": main_task})
                q.put(f"event: final_result\ndata: {json.dumps(result)}\n\n")
            except Exception as e:
                q.put(f"event: error\ndata: {json.dumps({'error': str(e)})}\n\n")
            finally:
                q.put("event: end_stream\ndata: Stream complete.\n\n")

        threading.Thread(target=run_agent_in_thread).start()
        
        while True:
            try:
                data = q.get(timeout=30) # Increased timeout for multi-step agent
                if "end_stream" in data: break
                yield data
            except queue.Empty: continue

    return Response(stream(), mimetype='text/event-stream')

# --- 5. REAL API PUSH ENDPOINT (PROTOTYPE) ---
@app.route('/api/push_prices', methods=['POST'])
def push_prices_to_channel_manager():
    HOTEL_ID_SEEKDA = "hotel_montreal_123"
    ROOM_TYPE_ID_SEEKDA = "standard_queen_room"
    SEEKDA_API_KEY = os.getenv("SEEKDA_API_KEY")
    SEEKDA_ENDPOINT = "https://api.seekda.com/v1/rates" # This is a hypothetical URL

    data = request.get_json()
    price = data.get('price')
    date = data.get('date')

    headers = {
        "Authorization": f"Bearer {SEEKDA_API_KEY}",
        "Content-Type": "application/json"
    }
    payload = {
        "hotelId": HOTEL_ID_SEEKDA,
        "updates": [{"date": date, "roomTypeId": ROOM_TYPE_ID_SEEKDA, "rate": price, "currency": "USD"}]
    }

    try:
        # For the demo, we simulate the call instead of making a real one
        print(f"SIMULATING successful API call to Seekda with payload: {json.dumps(payload)}")
        return jsonify({"status": "success", "message": f"Price ${price} for {date} pushed to Seekda."}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

# --- 6. MAIN EXECUTION BLOCK ---
if __name__ == '__main__':
    app.run(debug=True, port=5000)