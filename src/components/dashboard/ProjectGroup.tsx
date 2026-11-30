import { useState } from 'react';
import type { Project } from '../../types';
import { ProjectCard } from './ProjectCard';
import { ChevronDown, ChevronRight, Folder } from 'lucide-react';

interface ProjectGroupProps {
  title: string;
  projects: Project[];
  layout: 'grid' | 'list';
}

export function ProjectGroup({ title, projects, layout }: ProjectGroupProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  const containerClass =
    layout === 'grid'
      ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5'
      : 'flex flex-col gap-3';

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white group select-none"
      >
        {isExpanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 group-hover:text-gray-600" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-gray-600" />
        )}
        <Folder className="w-3.5 h-3.5 text-teal-600" />
        <span>{title}</span>
        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-gray-200 dark:bg-gray-800 text-gray-500">
          {projects.length}
        </span>
      </button>

      {isExpanded && (
        <div data-card-group="true" className={containerClass}>
          {projects.map((p, idx) => (
            <ProjectCard key={p.id} project={p} isLastCard={idx === projects.length - 1} />
          ))}
        </div>
      )}
    </div>
  );
}
