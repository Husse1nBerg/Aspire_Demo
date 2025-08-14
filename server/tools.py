import os
import json
from datetime import datetime, timedelta
from langchain_community.tools.tavily_search import TavilySearchResults
from langchain_openai import ChatOpenAI
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser

# --- AI-Powered Data Extraction Specialist ---
extraction_llm = ChatOpenAI(model="gpt-4", temperature=0)
extraction_prompt = ChatPromptTemplate.from_template(
    """You are an expert data extraction assistant. 
    Given a block of text from a web search, extract the names and prices of hotels.
    Return ONLY a valid JSON list of objects, where each object has a "name" (string) and a "price" (number).
    If no hotels or prices are found in the text, return an empty JSON list: [].
    
    Example: [{{"name": "Hotel Bonaventure", "price": 350.50}}, {{"name": "Le Centre Sheraton", "price": 410.00}}]
    
    Do not include any other text, explanation, or markdown in your response.
    
    Text to parse:
    {search_results}"""
)
json_parser = StrOutputParser()
extraction_chain = extraction_prompt | extraction_llm | json_parser


def get_competitor_prices(city: str, date: str) -> list[dict]:
    """
    Performs multiple, targeted web searches across different travel sites to find competitor hotel prices 
    and returns them as a single, consolidated list.
    """
    print(f"TOOL USED: Performing MULTI-SITE web search for prices in {city} on {date}...")
    
    # Using a more reliable, direct list of search queries for the demo
    search_queries = [
        f"hotel prices in downtown {city} on Booking.com for the night of {date}",
        f"hotel prices in downtown {city} on Expedia.com for the night of {date}",
        f"Marriott hotel price in downtown {city} for {date}",
        f"Hilton hotel price in downtown {city} for {date}",
        f"Hyatt hotel price in downtown {city} for {date}"
    ]
    
    all_search_results_text = ""
    search_tool = TavilySearchResults(max_results=3)

    for query in search_queries:
        print(f"  -> Searching: {query}")
        try:
            site_results = search_tool.invoke(query)
            all_search_results_text += f"--- Results for query: {query} ---\n{site_results}\n\n"
        except Exception as e:
            print(f"  -> Failed to search query '{query}': {e}")
            continue

    if not all_search_results_text:
        return []

    try:
        json_string_response = extraction_chain.invoke({"search_results": all_search_results_text})
        price_data = json.loads(json_string_response)
        
        unique_hotels = {}
        for hotel in price_data:
            name = hotel.get("name", "Unknown")
            price = hotel.get("price", 0)
            if price > 0 and (name not in unique_hotels or price < unique_hotels[name].get('price', float('inf'))):
                 unique_hotels[name] = {"name": name, "price": price, "source": "Web Search"}
        
        return list(unique_hotels.values())

    except Exception as e:
        print(f"Error in AI-powered search/extraction: {e}")
        return []

def get_internal_hotel_data(date: str, total_rooms: int, base_occupancy: int) -> dict:
    """
    Gets internal hotel metrics based on user-provided data for a specific date.
    """
    print(f"TOOL USED: Getting internal hotel data for {date} with {total_rooms} rooms...")
    target_date = datetime.strptime(date, "%Y-%m-%d")
    lead_time = (target_date - datetime.now()).days
    day_of_week = target_date.strftime("%A")
    pacing = "ahead of forecast" if lead_time < 14 else "on track"
    
    return {
        "pacing_status": pacing,
        "day_of_week": day_of_week,
        "lead_time_days": lead_time,
        "current_occupancy_percent": base_occupancy,
        "total_rooms": total_rooms
    }

def get_key_performance_indicators(recommended_price: float, current_occupancy: int, total_rooms: int) -> dict:
    """
    Calculates projected KPIs based on a recommended price, occupancy, and total room count.

    Args:
        recommended_price (float): The final price recommended by the agent.
        current_occupancy (int): The projected occupancy percentage for the target date.
        total_rooms (int): The total number of rooms in the hotel.
    """
    print(f"TOOL USED: Calculating KPIs for price ${recommended_price} and occupancy {current_occupancy}%...")
    
    projected_rooms_sold = int(total_rooms * (current_occupancy / 100))
    adr = recommended_price
    revpar = adr * (current_occupancy / 100)
    projected_revenue = projected_rooms_sold * adr
    
    return {
        "adr": round(adr, 2),
        "revpar": round(revpar, 2),
        "projected_occupancy_percent": current_occupancy,
        "projected_revenue": round(projected_revenue, 2)
    }