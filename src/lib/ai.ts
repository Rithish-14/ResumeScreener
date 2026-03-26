import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export interface ResumeAnalysis {
  candidateName: string;
  email: string;
  skills: string[];
  experience: string;
  education: string;
  score: number;
  summary: string;
}

export async function analyzeResume(resumeText: string, jobDescription: string): Promise<ResumeAnalysis> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `
      Analyze the following resume against the job description.
      
      Job Description:
      ${jobDescription}
      
      Resume:
      ${resumeText}
      
      Extract the candidate's name, email, key skills, experience summary, and education.
      Also, calculate a matching score from 0 to 100 based on how well the resume fits the job description.
      Provide a brief summary of why this score was given.
    `,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          candidateName: { type: Type.STRING },
          email: { type: Type.STRING },
          skills: { type: Type.ARRAY, items: { type: Type.STRING } },
          experience: { type: Type.STRING },
          education: { type: Type.STRING },
          score: { type: Type.NUMBER },
          summary: { type: Type.STRING }
        },
        required: ["candidateName", "email", "skills", "experience", "education", "score", "summary"]
      }
    }
  });

  return JSON.parse(response.text || "{}");
}
