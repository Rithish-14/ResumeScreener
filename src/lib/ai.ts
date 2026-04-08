import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

export interface ResumeAnalysis {
  candidateName: string;
  email: string;
  skills: string[];
  missingSkills: string[];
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
      Identify skills required by the job but missing from the resume.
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
          missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
          experience: { type: Type.STRING },
          education: { type: Type.STRING },
          score: { type: Type.NUMBER },
          summary: { type: Type.STRING }
        },
        required: ["candidateName", "email", "skills", "missingSkills", "experience", "education", "score", "summary"]
      }
    }
  });

  return JSON.parse(response.text || "{}");
}

export interface CareerAdvice {
  skill: string;
  learningSteps: string[];
  resources: string[];
  estimatedTime: string;
}

export async function getCareerCoachAdvice(missingSkills: string[], currentSkills: string[], jobRole: string): Promise<CareerAdvice[]> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `
      You are an AI Career Coach.
      
      Input:
      - Missing Skills: ${missingSkills.join(", ")}
      - Candidate Current Skills: ${currentSkills.join(", ")}
      - Target Job Role: ${jobRole}
      
      Task:
      For each missing skill, suggest a structured learning path:
      Step 1: Basics
      Step 2: Intermediate
      Step 3: Mini Project
      Step 4: Advanced Topic (optional)
      
      Also suggest free learning resources (YouTube / Docs) and estimated time to learn each skill.
    `,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            skill: { type: Type.STRING },
            learningSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            resources: { type: Type.ARRAY, items: { type: Type.STRING } },
            estimatedTime: { type: Type.STRING }
          },
          required: ["skill", "learningSteps", "resources", "estimatedTime"]
        }
      }
    }
  });

  return JSON.parse(response.text || "[]");
}
